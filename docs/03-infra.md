# 03 - Infrastructure (owner: `infra/`)

## Target
Azure. Terraform in `infra/terraform/`, Kubernetes manifests via Helm charts in `infra/helm/`.

## Subscription, resource group, and tags
- **Subscription:** `datadog-psa-sandbox`. Set it on the `azurerm` provider (`subscription_id` from the `ARM_SUBSCRIPTION_ID` env var; never hard-code the ID).
- **Resource group:** every Azure resource goes in `healthweb-ferron-rg`. Do not create any other resource groups.
- **AKS node resource group:** AKS always creates a managed node resource group. Name it `healthweb-ferron-rg-aks-nodes` via `node_resource_group`, and tag it with the tags below.
- **Required tags:** apply to the resource group and every taggable resource, through a single `local.common_tags` map merged into each resource's `tags`:

| Tag | Value |
|---|---|
| `ts_creator` | `edferron` |
| `ts_purpose` | `demo` |
| `ts_industry` | `healthcare` |
| `ts_team` | `psa` |

## Azure resources
| Resource | Notes |
|---|---|
| Resource group | `healthweb-ferron-rg` (see above) |
| AKS | System + user node pool, workload identity enabled, `dev` namespace minimum |
| Azure Container Registry | Images: `web-frontend`, `auth-api`, `member-api`, `provider-api`, `chatbot-service` |
| Azure SQL Server + Database | Basic/S0 tier is fine; private endpoint or firewall rule allowing AKS egress IP |
| Key Vault + CSI driver | Holds `ANTHROPIC_API_KEY`, `JWT_SIGNING_KEY`, `SQL_CONNECTION_STRING` |
| Public IP + NGINX ingress | HTTP is acceptable for the demo; TLS optional (do not require cert infrastructure) |

## Kubernetes layout
- Namespace `healthweb-<env>`.
- One Deployment + Service per component, 2 replicas for APIs, resource requests/limits set, liveness `/healthz`, readiness `/readyz`.
- Ingress routes (see 01-architecture): `/` to web, `/api/v1/auth` to auth, `/api/v1/members` and `/api/v1/wellness` to member, `/api/v1/providers` to provider, `/api/v1/chat` to chatbot. Chat route needs proxy buffering off for SSE (`nginx.ingress.kubernetes.io/proxy-buffering: "off"`).
- Datadog Agent via the Datadog Operator or Helm chart (APM, logs, DogStatsD enabled; `DD_ENV`, `DD_SERVICE`, `DD_VERSION` injected per Deployment).

## Secrets and config
| Name | Used by | Source |
|---|---|---|
| `JWT_SIGNING_KEY` | auth, member, provider, chatbot | Key Vault |
| `SQL_CONNECTION_STRING` | auth, member, provider | Key Vault |
| `SQL_ODBC_CONNECTION_STRING` | chatbot | Key Vault |
| `ANTHROPIC_API_KEY` | chatbot | Key Vault |
| `DD_API_KEY` | datadog agent | Key Vault |

## Database bootstrap
A Kubernetes Job (`db-init`) runs `db/schema.sql` then `db/seed/seed.sql` using `sqlcmd`. It must be idempotent (the schema script drops/recreates in dev only, guarded by `ALLOW_RESET=true`).

## Local development (`infra/local/docker-compose.yml`)
- `mssql` (mcr.microsoft.com/mssql/server:2022-latest), `db-init` job container running schema + seed, all five services, optional `datadog-agent`.
- Env file `infra/local/.env.example` documents all variables.

## CI/CD
GitHub Actions: build/test per component path filter, push to ACR, `helm upgrade --install` to `dev` on main.

## Acceptance criteria
- [ ] `terraform apply` creates all resources from scratch in `healthweb-ferron-rg` on the `datadog-psa-sandbox` subscription.
- [ ] Every taggable resource carries the four `ts_*` tags (check with `az resource list -g healthweb-ferron-rg --query "[?tags.ts_creator!='edferron']"`, which should return `[]`).
- [ ] `helm install` brings up all five workloads healthy.
- [ ] `db-init` job seeds the database; demo login works.
- [ ] Datadog shows all five services.
