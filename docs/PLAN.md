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

### CR-AUTH-1: Shared pins a SqlClient version that breaks on net8 runtime (Shared)
- **Requested by:** auth-api
- **Component:** `apps/api/src/Shared/Shared.csproj`
- **Problem:** Shared pins `Microsoft.Data.SqlClient` 8.0.0. That package depends on `Microsoft.Extensions.Caching.Memory` 10.0.15 and therefore `Microsoft.Extensions.DependencyInjection.Abstractions` 10.0.x. `HealthWeb.Shared.dll` compiles against those 10.x assemblies, so an image on the `dotnet/aspnet:8.0` runtime fails at startup with `FileNotFoundException: ... DependencyInjection.Abstractions, Version=10.0.0.0`. Local tests did not catch this because they run under `DOTNET_ROLL_FORWARD=Major` on the .NET 11 runtime, which ships the 10.x assemblies. Separately, 8.0.0 throws `PlatformNotSupportedException` on macOS arm64 and Linux arm64.
- **Proposed change:** Pin `Microsoft.Data.SqlClient` to 7.0.1 in Shared. Its `Microsoft.Extensions.*` dependency is `Caching.Memory` 8.0.1, which keeps DI and Logging on 8.x. It still pulls `System.Text.Json`, `System.Threading.Channels`, and `DiagnosticSource` at 10.0.3; the scratch run tolerated these, but they should be checked when the pin is made. Verified in a scratch copy: with this change the image starts on net8, `/healthz` and `/readyz` return 200, and register, strict login with the demo member, wrong-password 401, and a no-secrets log check all behave as specified.
- **Workaround in Auth.Api (current):** Auth.Api pins `Microsoft.Data.SqlClient` 7.0.1 with `NU1605` suppressed. This does not fix the runtime failure, because `Shared.dll` still requests SqlClient 8.0.0 and its 10.x dependencies. Auth.Api is not runnable on net8 until this CR is merged.
- **Impact:** Member API and Provider API share the same Shared pin and have the same startup risk. Their tests must also run with the net8 runtime and not rely on roll-forward.
- **Also noted:** The 10.0.15 `System.Text.Json` that Shared pulls in carries NU1903 advisories (GHSA-jhxf-6qff-p2jg, GHSA-mr7c-36pq-2g89). Revisit the Shared dependency set when pinning.
- **Status:** Open. Awaiting api-shared owner.

## Launch order tip
Run api-shared and database agents first; once they merge, launch the remaining six in parallel, each in its own git worktree/branch, and merge in the order above.
