# HealthWeb infrastructure

Demo infrastructure for the HealthWeb member portal. All data is synthetic. Everything Azure lives in `healthweb-ferron-rg` in subscription `datadog-psa-sandbox`. HTTP only, no TLS certificates.

| Path | What it is |
|---|---|
| `terraform/` | Azure resources: resource group, AKS with workload identity, ACR, Azure SQL, Key Vault, static IPs, identities |
| `datadog/` | Datadog monitors and SLOs as code |
| `helm/healthweb/` | Chart for the five workloads, their ingress routes, and the `db-init` Job |
| `helm/ingress-nginx/`, `helm/datadog/`, `helm/install-platform.sh` | Cluster-wide components installed once per cluster |
| `local/` | Docker Compose stack, `.env.example`, `smoke.sh` |
| `power.sh`, `COST.md` | Pause, resume, or rebuild the Azure environment to save cost |

## Prerequisites

- Azure CLI, Terraform >= 1.6, Helm 3, kubectl, Docker with Compose v2, jq, curl.
- Logged in with `az login`, and `ARM_SUBSCRIPTION_ID` set to the sandbox subscription ID. It is never stored in the repo.
- Azure SQL provisioning is restricted in eastus2 on `datadog-psa-sandbox`, so `terraform.tfvars` sets `sql_location = "eastus"`.

## Azure permissions required

- Contributor on `healthweb-ferron-rg`, and on the subscription for the AKS node resource group (`healthweb-ferron-rg-aks-nodes`, created by AKS).
- User Access Administrator or Owner on the resource group, for role assignments (AKS network, ACR pull, Key Vault roles, and workload identity).
- Key Vault Secrets Officer for the deployer (Terraform grants this to the caller when it creates the vault; the caller needs permission to create role assignments).
- Azure AD: permission to create federated identity credentials on user-assigned identities.
- Compute quota in the chosen region for `Standard_D2s_v5` x1 (system) and `Standard_D4s_v5` x2 (user).

## Variables you supply

| Name | Where | Purpose |
|---|---|---|
| `ARM_SUBSCRIPTION_ID` | environment | Target subscription. Not hard-coded. |
| `TF_VAR_anthropic_api_key` | environment | Stored in Key Vault as `anthropic-api-key`. |
| `TF_VAR_datadog_api_key` | environment | Stored in Key Vault as `dd-api-key`. |
| `location`, `sql_client_ips`, `github_repository` | `terraform/terraform.tfvars` (copy from `.example`) | Optional. `github_repository` enables the GitHub OIDC deployer. |
| `DD_APP_KEY`, `DD_API_KEY` | environment | Only for `datadog/` (the Datadog provider reads them). |

## Deploy to Azure

```bash
cd infra/terraform
terraform init
terraform apply
```

Terraform outputs the values the next steps need: `resource_group_name`, `aks_name`, `key_vault_name`, `acr_login_server`, `sql_server_fqdn`, `workload_identity_client_id`, `tenant_id`, `ingress_public_ip`, `ingress_fqdn`. The site is served at `http://<ingress_fqdn>` (default `healthweb-ferron.eastus2.cloudapp.azure.com`, set by `ingress_dns_label`).

Install the cluster components once per cluster:

```bash
RESOURCE_GROUP=healthweb-ferron-rg AKS_NAME=aks-healthweb-dev \
KV_NAME=<key_vault_name> INGRESS_IP=<ingress_public_ip> \
DATADOG_CHART_VERSION=<pinned chart version, optional> \
infra/helm/install-platform.sh
```

Build the images into ACR, then install the chart. The first install runs `db-init`, which creates the schema and seeds data:

```bash
ACR=<acr_login_server>
helm upgrade --install healthweb infra/helm/healthweb \
  -n healthweb-dev --create-namespace -f infra/helm/healthweb/values-dev.yaml \
  --set global.imageRegistry=$ACR \
  --set workloadIdentity.clientId=<workload_identity_client_id> \
  --set workloadIdentity.tenantId=<tenant_id> \
  --set keyVault.name=<key_vault_name> \
  --set dbInit.sqlServer=<sql_server_fqdn> \
  --wait --timeout 10m
```

Apply Datadog monitors and SLOs (needs `DD_API_KEY` and `DD_APP_KEY`):

```bash
cd infra/datadog && terraform init && terraform apply -var notify="@you@example.com"
```

## Local stack

```bash
cp infra/local/.env.example infra/local/.env   # fill in MSSQL_SA_PASSWORD and JWT_SIGNING_KEY
docker compose -f infra/local/docker-compose.yml up --build
# optional Datadog Agent: add --profile datadog and set DD_API_KEY
infra/local/smoke.sh
```

The web app and APIs are served through the gateway on `http://localhost:${GATEWAY_PORT:-8080}`. Keep `MOCK_LLM=true` when you have no Anthropic key.

## CI and deploy

The workflows live in `.github/workflows/`:

- `ci.yml`: build, test, and lint per component on pull requests and pushes. The .NET job starts a SQL Server service container and seeds it with `db/Dockerfile.init`.
- `deploy-dev.yml`: on push to `main`, builds changed components with `az acr build` and runs `helm upgrade --install` into `healthweb-dev`. Run it manually (`workflow_dispatch`) to rebuild and deploy everything. Each built image is deployed as `repo:<sha>@<digest>`, with the digest read from ACR, so a rebuild under the same commit still rolls the pods.

The deploy signs in to Azure with GitHub OIDC (set `github_repository` in `terraform.tfvars`), so it needs no GitHub secrets. Run `terraform apply` and `install-platform.sh` once before the first deploy.

Repository variables the deploy workflow needs: `AZURE_CLIENT_ID` (the `github_deployer_client_id` output), `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `ACR_NAME`, `WORKLOAD_IDENTITY_CLIENT_ID`, `KEY_VAULT_NAME`, `SQL_SERVER_FQDN`, `SQL_ADMIN_LOGIN`, and optionally `VITE_DD_APPLICATION_ID`, `VITE_DD_CLIENT_TOKEN`, `VITE_DD_SITE`, `VITE_DD_REMOTE_CONFIGURATION_ID`. The `DD_API_KEY` repository secret is used by CI Visibility and to upload the web source maps.

## Switching Datadog orgs

The `DD_ORG` repository variable selects the Datadog org everything reports to. When it is unset, the original settings are used: `DD_API_KEY`, `VITE_DD_APPLICATION_ID`, `VITE_DD_CLIENT_TOKEN`, `VITE_DD_REMOTE_CONFIGURATION_ID`, `VITE_DD_SITE`. When it is set to a label such as `NEW`, the same names with a `_NEW` suffix are used instead. A label is upper-case letters, digits and `_`.

| Setting | Kind | Used for |
|---|---|---|
| `DD_API_KEY_<ORG>` | GitHub secret (required) | Datadog Agent (APM, logs, metrics, LLM Observability), source map upload, CI Visibility |
| `VITE_DD_APPLICATION_ID_<ORG>` | GitHub variable (required) | RUM |
| `VITE_DD_CLIENT_TOKEN_<ORG>` | GitHub variable (required) | RUM, browser logs |
| `VITE_DD_REMOTE_CONFIGURATION_ID_<ORG>` | GitHub variable (optional) | RUM remote configuration |
| `VITE_DD_SITE_<ORG>` | GitHub variable (optional, falls back to `VITE_DD_SITE`, then `datadoghq.com`) | Every Datadog endpoint |
| `DD_API_KEY_<ORG>`, `DD_APP_KEY_<ORG>` | `.env.azure` (local) | `power.sh` downtimes and `rebuild`, `infra/datadog` Terraform |

Switch to an org, or back with `gh variable delete DD_ORG`:

```bash
gh variable set DD_ORG --body NEW
gh workflow run deploy-dev.yml --ref main    # rebuilds the web bundle with that org's RUM settings
gh run watch "$(gh run list --workflow deploy-dev.yml --limit 1 --json databaseId -q '.[0].databaseId')"
```

Run this while the cluster is up (`infra/power.sh up`). The deploy run fails early if the chosen org is missing a required setting. It replaces the Agent's API key and restarts the Agent only when the key changed. CI picks up the new org on its next run.

Monitors and SLOs live in each org separately, so there is nothing to switch. Apply them once per org, each in its own Terraform workspace, so the states stay apart:

```bash
cd infra/datadog && terraform init
terraform workspace new NEW        # once; later: terraform workspace select NEW
DD_API_KEY="$DD_API_KEY_NEW" DD_APP_KEY="$DD_APP_KEY_NEW" terraform apply -var notify="@you@example.com"
```

The original org uses the `default` workspace.

## Known limits

- Terraform state holds the generated SQL admin password, the JWT signing key, and the Anthropic and Datadog keys. Use a remote backend with restricted access before sharing this state.
- `db-init` runs only on the first install. Schema or seed changes need a deliberate re-run (`dbInit.onUpgrade=true`, with `dbInit.allowReset` if the schema changes).
- The GitHub deployer's AKS RBAC Writer role only matters if Azure RBAC for Kubernetes is enabled, and it is not in `aks.tf`. Until it is, the deployer relies on the cluster credentials from `az aks get-credentials`.
- Cluster add-ons are installed by script, not Terraform, so they are not tracked in state.
