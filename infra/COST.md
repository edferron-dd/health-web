# Cost control: pausing and resuming HealthWeb in Azure

`infra/power.sh` turns the environment off when nobody is demoing it and brings it back on before a demo. Everything lives in `healthweb-ferron-rg` (and the AKS node group `healthweb-ferron-rg-aks-nodes`) in `datadog-psa-sandbox`.

## What costs money

Prices are rough Azure list prices (pay-as-you-go, eastus2), per month.

| Resource | Running | What `down` does | Stopped |
|---|---|---|---|
| AKS nodes: 1 x D2s_v5 (system) + 2 x D4s_v5 (user) | ~$350 | Deallocated by `az aks stop` | $0 |
| Node OS disks (3 x 128 GB managed) | ~$60 | Removed with the nodes | $0 |
| AKS control plane (Free tier) | $0 | | $0 |
| Standard load balancer (`kubernetes`) | ~$18 | Kept by stop; removed by `--delete-cluster` | $0-18 |
| Azure SQL `healthweb`, S0 | ~$15 | Scaled to Basic (database is ~25 MB, Basic allows 2 GB) | ~$5 |
| 2 x Standard public IPs (ingress, egress) | ~$7 | Kept, so the site URL and SQL firewall rule stay valid | ~$7 |
| ACR Basic | ~$5 | Kept, so images are not rebuilt | ~$5 |
| Key Vault, managed identities | ~$0 | Kept | ~$0 |
| **Total** | **~$450** | | **~$17-35** |

About 90% of the cost is the AKS nodes, so stopping the cluster is the change that matters.

## Three levels

1. **Pause (default, recommended):** `infra/power.sh down`. Runs `az aks stop`, which deallocates every node but keeps the cluster's state: Helm releases, the Datadog Agent, ingress-nginx, secrets, and the OIDC issuer. It also scales SQL to Basic. `infra/power.sh up` brings everything back in about 10 minutes, with no rebuild or redeploy.
2. **Delete the cluster:** `infra/power.sh down --delete-cluster`. Uses Terraform to destroy only the AKS cluster and what hangs off it (node pool, federated credentials, cluster role assignments). The IPs, ACR, Key Vault, identities and SQL data are kept. This also saves the load balancer. Use it for long breaks, or if a stopped cluster will not start. Bring it back with `infra/power.sh rebuild`, which takes about 25-30 minutes.
3. **Rebuild (also the recovery path):** `infra/power.sh rebuild`. Runs `terraform apply` (recreates anything missing and resets SQL to S0), then `infra/helm/install-platform.sh`, then the `deploy-dev` GitHub workflow, which rebuilds every image and installs the chart. It then waits for the pods and smoke-checks the site. It is safe to run on an environment that is already up.

## Commands

```bash
az login
infra/power.sh status                 # what is running, SQL tier, site URL, rough cost
infra/power.sh down                   # pause
infra/power.sh down --keep-sql        # pause, but leave SQL on S0
infra/power.sh down --no-downtime     # pause without muting Datadog monitors
infra/power.sh up                     # resume, wait for pods, check http://healthweb-ferron.eastus2.cloudapp.azure.com/
infra/power.sh down --delete-cluster  # delete AKS only (asks to confirm; --yes skips)
infra/power.sh rebuild                # recreate and redeploy (Terraform shows the plan and asks; --yes skips)
```

`rebuild` and `--delete-cluster` load `TF_VAR_anthropic_api_key` and `TF_VAR_datadog_api_key` from `.env.azure` (repo root) or `apps/.env.azure`, and need `terraform`, `helm`, `kubectl`, `gh` and `jq`. `status`, `down` and `up` need only `az`, plus `kubectl` for `up`.

## Things to know

- **Datadog monitors are muted automatically.** Before stopping anything, `down` creates a Datadog downtime with no end time, scoped to `env:dev`, on monitors tagged `project:healthweb` and `env:dev` (every monitor in `infra/datadog/`). `up` and `rebuild` cancel it after the site passes its smoke check. If `rebuild` fails part-way, the downtime stays until a later run succeeds. Only downtimes whose message starts with `[healthweb-power]` are cancelled, so ones you set by hand are left alone. Running `down` twice does not create a second one.
  - Keys: `DD_APP_KEY` plus `DD_API_KEY`, which falls back to `TF_VAR_datadog_api_key`. Both are read from the shell or `.env.azure`. Add `export DD_APP_KEY=...` to `apps/.env.azure`. Without the keys the script warns and carries on. `--no-downtime` skips this step.
  - Overrides: `DD_SITE` (default `datadoghq.com`), `DD_DOWNTIME_SCOPE`, `DD_MONITOR_TAGS`.
- **Stop limits.** A stopped AKS cluster cannot be upgraded or scaled. Azure may refuse to start a cluster that has been stopped for many months or whose Kubernetes version has gone out of support. If `up` fails, use `rebuild`.
- **The URL is stable.** The ingress IP and its DNS label are Terraform resources outside the cluster, so `http://healthweb-ferron.eastus2.cloudapp.azure.com/` stays the same through every level.
- **Data is kept.** SQL is never deleted. On a rebuild, `db-init` re-applies the schema and seed with `ALLOW_RESET=false`, as every manual `deploy-dev` run already does.
- **Terraform drift.** After `down`, SQL is Basic while Terraform expects S0. Run `up` or `rebuild` before any unrelated `terraform apply`, or that apply will scale SQL back to S0 (harmless, but it costs more).
- **GitHub deploys while paused.** A push to `main` while the cluster is stopped makes the `deploy-dev` Helm step fail. Run `up` first, or re-run the workflow afterwards.

## Not changed, but worth considering

- **Smaller nodes.** The two D4s_v5 user nodes are about $280 a month on their own. If the workloads fit, `user_node_vm_size = "Standard_D2s_v5"` or `user_node_count = 1` halves that while the cluster is running.
- **Scheduled pause.** Running `infra/power.sh down` on a nightly cron (or as a GitHub workflow using the deployer identity, which would need Contributor on the cluster) would stop the cluster from running overnight after a demo.
