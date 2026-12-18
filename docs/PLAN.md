# Plan

## Phase 0 (human, sequential)
- [ ] Review and freeze `docs/02-contracts.md` and `db/schema.sql`.
- [ ] Place official Datadog logo files in `apps/web-frontend/public/assets/`.
- [ ] Provide an Anthropic API key (local `.env`, never committed).
- [ ] Log in to Azure (`az login`) and select the `datadog-ese-sandbox` subscription (`az account set --subscription datadog-ese-sandbox`). All resources go in `healthweb-ferron-rg` with the `ts_*` tags (see `docs/03-infra.md`).

## Phase 1 (start first, short)
- [ ] **api-shared** agent: solution scaffold + Shared library (unblocks the other .NET agents; ~small task).
- [ ] **database** agent: init image, verify.sql (schema + seed already provided).

## Phase 2 (parallel)
| Agent | Doc | Depends on | Can mock |
|---|---|---|---|
| auth-api | components/auth-api.md | api-shared, database | - |
| member-api | components/member-api.md | api-shared, database | - |
| provider-api | components/provider-api.md | api-shared, database | - |
| web-frontend | components/web-frontend.md | contracts | mock server |
| chatbot-service | components/chatbot-service.md | contracts | `MOCK_LLM`, `MOCK_APIS` |
| infra | 03-infra.md | image names | - |

## Phase 3
- [ ] Integration: docker compose end to end, smoke test script (`infra/local/smoke.sh`: register, login, id card, dentist search, enroll, chat).
- [ ] Deploy to AKS dev, Datadog validation per 04-observability acceptance criteria.

## Status
- [ ] api-shared  - [ ] database  - [ ] auth-api  - [ ] member-api
- [ ] provider-api  - [ ] web-frontend  - [ ] chatbot-service  - [ ] infra

## Contract Change Requests
(none)

## Launch order tip
Run api-shared and database agents first; once they merge, launch the remaining six in parallel, each in its own git worktree/branch, and merge in the order above.
