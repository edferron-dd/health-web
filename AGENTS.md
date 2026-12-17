# HealthWeb (member-portal demo)

Demo health-plan member portal inspired by a payer member site. **All data is synthetic. No real PHI.**
Branded with the Datadog theme and logo (see `docs/05-design-system.md`).

## Read first (every agent)
1. `docs/00-overview.md`
2. `docs/02-contracts.md`
3. Your component file in `docs/components/`
4. Any other doc your component file lists

## Global rules
- Write only inside the directory your component file says you own.
- Never edit `docs/02-contracts.md` or `db/schema.sql`. Propose changes under "Contract Change Requests" in `docs/PLAN.md`.
- Config via environment variables. No secrets committed. `.env.example` files only.
- Every service exposes `GET /healthz` (liveness) and `GET /readyz` (readiness, checks DB where relevant).
- Follow `docs/04-observability.md` (Datadog unified service tagging, structured JSON logs, trace correlation).
- Authentication is demo-grade by design (see `docs/02-contracts.md#auth`). Do not add certificates, identity providers, or extra infrastructure.

## Stack
| Layer | Tech |
|---|---|
| Web | React 18 + TypeScript + Vite |
| API layer | .NET 8 (C#) minimal APIs, one project per service |
| Chatbot | Python 3.12, FastAPI, Anthropic SDK |
| Database | Azure SQL (SQL Server container locally) |
| Hosting | Azure Kubernetes Service (AKS) |
| Observability | Datadog (Agent DaemonSet, APM, RUM, Logs) |

## Component index
| Component | Doc | Directory |
|---|---|---|
| Database + seed | `docs/components/database.md` | `db/` |
| Auth API (.NET) | `docs/components/auth-api.md` | `apps/api/src/Auth.Api/` |
| Member API (.NET) | `docs/components/member-api.md` | `apps/api/src/Member.Api/` |
| Provider API (.NET) | `docs/components/provider-api.md` | `apps/api/src/Provider.Api/` |
| Shared .NET library | `docs/components/api-shared.md` | `apps/api/src/Shared/` |
| Chatbot (Python) | `docs/components/chatbot-service.md` | `apps/chatbot-service/` |
| Web frontend (React) | `docs/components/web-frontend.md` | `apps/web-frontend/` |
| Infrastructure | `docs/03-infra.md` | `infra/` |

## Commands (targets every service must support in its own Makefile or script)
- Build: `make build SERVICE=<name>`
- Test: `make test SERVICE=<name>`
- Lint: `make lint SERVICE=<name>`
- Local stack: `docker compose -f infra/local/docker-compose.yml up`
