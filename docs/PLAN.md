# Plan

## Phase 0 (human, sequential)
- [ ] Review and freeze `docs/02-contracts.md` and `db/schema.sql`.
- [ ] Place official Datadog logo files in `apps/web-frontend/public/assets/`.
- [ ] Provide an Anthropic API key (local `.env`, never committed).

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
Raised by web-frontend. The frontend follows the contract as written in every case below.

1. **GET /providers: ZIP requirement.** Contract says `zip` is required for distance sort, but `type` is the only field marked required. The mock and the UI require `zip` for any search and return 404 for unknown ZIPs. Proposal: state explicitly whether a ZIP-less search (sorted by name, `distanceMiles: null`) is allowed.
2. **Provider.distanceMiles nullability.** The `Provider` example shows a number. Without `zip` it must be `null`. Proposal: declare it `number | null` in the contract.
3. **Chat message role enum.** `GET /chat/sessions/{id}` returns `messages[].role` with no enum. The UI maps `user` and `assistant` and skips anything else. Proposal: document the enum (`user`, `assistant`, and whether `tool` messages are returned).
4. **Local dev has no single origin.** Four services need four ports, but the browser calls one origin. The frontend's Vite proxy routes `/api/v1/{auth,members,wellness,providers,chat}` to per-service targets (`VITE_*_API_URL`, falling back to `VITE_API_BASE`). Proposal: document fixed local ports for each service, or add a local gateway to docker compose.
5. **No plans list endpoint.** `POST /auth/register` accepts `planId`, but nothing lists plans, so the register form cannot offer a choice. The UI omits `planId` and uses the default plan `1`. Proposal: add `GET /plans` (public) or document the fixed IDs.
6. **Empty password on login.** The contract does not define the status for an empty password. The mock returns 400 `validation_failed`. The UI blocks empty passwords client-side. Proposal: specify 400.

## Launch order tip
Run api-shared and database agents first; once they merge, launch the remaining six in parallel, each in its own git worktree/branch, and merge in the order above.
