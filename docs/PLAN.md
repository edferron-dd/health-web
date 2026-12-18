# Plan

## Phase 0 (human, sequential)
- [ ] Review and freeze `docs/02-contracts.md` and `db/schema.sql`.
- [ ] Place official Datadog logo files in `apps/web-frontend/public/assets/`.
- [ ] Provide an Anthropic API key (local `.env`, never committed).
- [ ] Log in to Azure (`az login`) and select the `datadog-psa-sandbox` subscription (`az account set --subscription datadog-psa-sandbox`). All resources go in `healthweb-ferron-rg` with the `ts_*` tags (see `docs/03-infra.md`).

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

### CR-AUTH-1: Shared pins a SqlClient version that breaks on net8 runtime (Shared)
- **Requested by:** auth-api
- **Component:** `apps/api/src/Shared/Shared.csproj`
- **Problem:** Shared pins `Microsoft.Data.SqlClient` 8.0.0. That package depends on `Microsoft.Extensions.Caching.Memory` 10.0.15 and therefore `Microsoft.Extensions.DependencyInjection.Abstractions` 10.0.x. `HealthWeb.Shared.dll` compiles against those 10.x assemblies, so an image on the `dotnet/aspnet:8.0` runtime fails at startup with `FileNotFoundException: ... DependencyInjection.Abstractions, Version=10.0.0.0`. Local tests did not catch this because they run under `DOTNET_ROLL_FORWARD=Major` on the .NET 11 runtime, which ships the 10.x assemblies. Separately, 8.0.0 throws `PlatformNotSupportedException` on macOS arm64 and Linux arm64.
- **Proposed change:** Pin `Microsoft.Data.SqlClient` to 7.0.1 in Shared. Its `Microsoft.Extensions.*` dependency is `Caching.Memory` 8.0.1, which keeps DI and Logging on 8.x. It still pulls `System.Text.Json`, `System.Threading.Channels`, and `DiagnosticSource` at 10.0.3; the scratch run tolerated these, but they should be checked when the pin is made. Verified in a scratch copy: with this change the image starts on net8, `/healthz` and `/readyz` return 200, and register, strict login with the demo member, wrong-password 401, and a no-secrets log check all behave as specified.
- **Workaround in Auth.Api (current):** Auth.Api pins `Microsoft.Data.SqlClient` 7.0.1 with `NU1605` suppressed. This does not fix the runtime failure, because `Shared.dll` still requests SqlClient 8.0.0 and its 10.x dependencies. Auth.Api is not runnable on net8 until this CR is merged.
- **Impact:** Member API and Provider API share the same Shared pin and have the same startup risk. Their tests must also run with the net8 runtime and not rely on roll-forward.
- **Also noted:** The 10.0.15 `System.Text.Json` that Shared pulls in carries NU1903 advisories (GHSA-jhxf-6qff-p2jg, GHSA-mr7c-36pq-2g89). Revisit the Shared dependency set when pinning.
- **Status:** Resolved. Shared now pins `Microsoft.Data.SqlClient` 7.1.2, which resolves `Microsoft.Extensions.*` 8.x. Auth.Api's 7.0.1 pin and `NU1605` suppression were removed; all three API images start and serve requests on `dotnet/aspnet:8.0`.

### CR-WEB-1..6: Frontend contract clarifications (contracts)
Raised by web-frontend. The frontend follows the contract as written in every case below.

1. **GET /providers: ZIP requirement.** Contract says `zip` is required for distance sort, but `type` is the only field marked required. The mock and the UI require `zip` for any search and return 404 for unknown ZIPs. Proposal: state explicitly whether a ZIP-less search (sorted by name, `distanceMiles: null`) is allowed.
2. **Provider.distanceMiles nullability.** The `Provider` example shows a number. Without `zip` it must be `null`. Proposal: declare it `number | null` in the contract.
3. **Chat message role enum.** `GET /chat/sessions/{id}` returns `messages[].role` with no enum. The UI maps `user` and `assistant` and skips anything else. Proposal: document the enum (`user`, `assistant`, and whether `tool` messages are returned).
4. **Local dev has no single origin.** Four services need four ports, but the browser calls one origin. The frontend's Vite proxy routes `/api/v1/{auth,members,wellness,providers,chat}` to per-service targets (`VITE_*_API_URL`, falling back to `VITE_API_BASE`). Proposal: document fixed local ports for each service, or add a local gateway to docker compose.
5. **No plans list endpoint.** `POST /auth/register` accepts `planId`, but nothing lists plans, so the register form cannot offer a choice. The UI omits `planId` and uses the default plan `1`. Proposal: add `GET /plans` (public) or document the fixed IDs.
6. **Empty password on login.** The contract does not define the status for an empty password. The mock returns 400 `validation_failed`. The UI blocks empty passwords client-side. Proposal: specify 400.

### CR-MEMBER-WS-1: WebSocket transport for the Member API (contracts)
- **Requested by:** web-frontend / member-api
- **Change:** Add `GET /api/v1/members/ws` (WebSocket upgrade, anonymous). The web frontend sends all Member API calls (`/members/me`, `/members/me/id-card`, `/wellness/*`) over it; other services keep HTTP, and the HTTP routes are unchanged (the chatbot still calls them).
- **Frames (JSON text, up to 64 KiB):** request `{"type":"request","id":"<1-64 chars>","method":"GET|POST|DELETE","path":"/api/v1/...","token":"<JWT>","headers":{"traceparent":"…","x-datadog-*":"…"},"body":<json>}`; response `{"type":"response","id":"…","status":<http status>,"body":<json>}`. Status and body are exactly what the HTTP route returns, including the standard error envelope.
- **Rules:** only Member API paths (others get 404 `not_found`); the token travels per frame because browsers cannot set headers on an upgrade; trace headers are continued so RUM resources link to APM traces.
- **Status:** Implemented in `Member.Api/MemberSocket.cs` and `web-frontend/src/api/memberSocket.ts`; awaiting a contract update.

### CR-PROVIDER-NEAREST-ZIPS-1: Nearest ZIP suggestions (contracts)
- **Requested by:** web-frontend / provider-api
- **Change:** Add `GET /api/v1/providers/nearest-zips?zip=<5 digits>&limit=<1-10, default 3>` (public). 200 `[{ "zip": "55379", "city": "Shakopee", "state": "MN" }]`; 400 `validation_failed` for a bad `zip` or `limit`.
- **Why:** `/providers` returns 404 `not_found` for a ZIP outside `zip_codes`. The web frontend then shows "The nearest ZIP codes are" with up to three links that re-run the search.
- **Rule:** an unknown ZIP has no coordinates, so "nearest" is the smallest numeric difference between ZIP codes (ties broken by ZIP). ZIPs are assigned by region, so this lands in the same area. The 404 envelope for `/providers` is unchanged.
- **Status:** Implemented in `Provider.Api/Providers/ProviderEndpoints.cs` and `web-frontend/src/pages/FindCarePage.tsx`; awaiting a contract update.

## Launch order tip
Run api-shared and database agents first; once they merge, launch the remaining six in parallel, each in its own git worktree/branch, and merge in the order above.
