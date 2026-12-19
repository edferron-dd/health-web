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
- **Frames (JSON text, up to 64 KiB):** request `{"type":"request","id":"<1-64 chars>","method":"GET|POST|PUT|DELETE","path":"/api/v1/...","token":"<JWT>","headers":{"traceparent":"…","x-datadog-*":"…"},"body":<json>}`; response `{"type":"response","id":"…","status":<http status>,"body":<json>}`. Status and body are exactly what the HTTP route returns, including the standard error envelope.
- **Rules:** only Member API paths (others get 404 `not_found`); the token travels per frame because browsers cannot set headers on an upgrade; trace headers are continued so RUM resources link to APM traces.
- **Status:** Implemented in `Member.Api/MemberSocket.cs` and `web-frontend/src/api/memberSocket.ts`; awaiting a contract update.

### CR-PROVIDER-NEAREST-ZIPS-1: Nearest ZIP suggestions (contracts)
- **Requested by:** web-frontend / provider-api
- **Change:** Add `GET /api/v1/providers/nearest-zips?zip=<5 digits>&limit=<1-10, default 3>` (public). 200 `[{ "zip": "55379", "city": "Shakopee", "state": "MN" }]`; 400 `validation_failed` for a bad `zip` or `limit`.
- **Why:** `/providers` returns 404 `not_found` for a ZIP outside `zip_codes`. The web frontend then shows "The nearest ZIP codes are" with up to three links that re-run the search.
- **Rule:** an unknown ZIP has no coordinates, so "nearest" is the smallest numeric difference between ZIP codes (ties broken by ZIP). ZIPs are assigned by region, so this lands in the same area. The 404 envelope for `/providers` is unchanged.
- **Status:** Implemented in `Provider.Api/Providers/ProviderEndpoints.cs` and `web-frontend/src/pages/FindCarePage.tsx`; awaiting a contract update.

### CR-DB-APPOINTMENTS-1: Appointments table and member phone (database)
- **Requested by:** the repo owner (direct request to add appointment capabilities to the database), so `db/schema.sql` was changed without waiting for this CR.
- **Change:** new `dbo.appointments` (`appointment_id`, `member_id` → members, `provider_id` → providers, `starts_at` DATETIME2(0) UTC, `duration_minutes` default 30, `reason` up to 500, `created_at`, `updated_at`), unique `(provider_id, starts_at)` and `(member_id, starts_at)`, index `(member_id, starts_at)`. New nullable `members.phone` NVARCHAR(20), added with `ALTER` so existing databases upgrade in place. The reset block and the seed clear `appointments` first; the seed adds two upcoming appointments for the demo member, dated from load time.

### CR-MEMBER-APPOINTMENTS-1: Appointment endpoints (contracts)
- **Requested by:** web-frontend / member-api
- **Change:** JWT required; the member always comes from the token.
  | Method | Path | Body | Success |
  |---|---|---|---|
  | GET | `/members/me/appointments` | | 200 `Appointment[]` (by `startsAt`) |
  | GET | `/members/me/appointments/{id}` | | 200 `Appointment` |
  | POST | `/members/me/appointments` | `{ providerId, startsAt, reason? }` | 201 `Appointment` |
  | PUT | `/members/me/appointments/{id}` | `{ startsAt, reason? }` | 200 `Appointment` |
  | DELETE | `/members/me/appointments/{id}` | | 204 |
  `Appointment` = `{ appointmentId, startsAt, durationMinutes, reason, createdAt, updatedAt, provider: { providerId, type, name, practiceName, specialty, address, city, state, zip, phone } }`.
- **Rules:** `startsAt` is ISO-8601 with an offset, on a 15-minute boundary, in the future and at most a year ahead (400). Pharmacies cannot be booked (400); unknown provider 404. Another member's appointment is 404. A provider or member already booked at that time is 409. Past appointments cannot be edited (409) but can be deleted. Metrics `healthweb.appointment.scheduled` / `.rescheduled` / `.cancelled` tagged `provider_type`.
- **Transport:** the paths are under `/members/`, so the web frontend sends them over the Member API WebSocket; the socket now also accepts `PUT`.

### CR-MEMBER-PROFILE-1: Profile update (contracts)
- **Change:** `PUT /members/me` with `{ firstName, lastName, email, zip, phone? }` → 200 `Member`. `Member` gains `phone` (string or null). Email is trimmed, lower-cased and must be unique (409). Member number, date of birth and plan are read-only. Metric `healthweb.member.profile_updated`.

### CR-AUTH-PASSWORD-1: Change password (contracts)
- **Change:** `POST /auth/password` (JWT required) with `{ currentPassword, newPassword }` → 204. New password at least 8 characters and different from the current one (400). The current password must match the stored hash when `DEMO_LENIENT_AUTH=false` (403 `forbidden` if not); with lenient auth it only has to be present, like login. Metric `healthweb.auth.password_change` tagged `result`.

### CR-DB-CLAIMS-1: Claims table (database)
- **Requested by:** the repo owner (direct request to add claims), so `db/schema.sql` was changed without waiting for this CR.
- **Change:** new `dbo.claims` (`claim_id`, computed persisted `claim_number` `CLM-0000001` (unique), `member_id` → members, nullable `provider_id` → providers, `provider_name` up to 200 for out-of-network care, `claim_type` (`medical|dental|vision|pharmacy`), `service_date` DATE, `description` up to 500, `billed_amount` DECIMAL(10,2) > 0, nullable `allowed_amount` and `member_owes`, `status` (`submitted|in_review|approved|denied|paid`, default `submitted`), `status_reason`, `submitted_at`, `updated_at`). A check requires `provider_id` or `provider_name`. Index `(member_id, service_date DESC)`. The reset block and the seed clear `claims` first; the seed adds five claims for the demo member, one per status, dated back from load time. `db/verify.sql` checks 50008 and 50009.

### CR-MEMBER-CLAIMS-1: Claim endpoints behind the `claims-feature` flag (contracts)
- **Requested by:** the repo owner (view and file claims, behind a Datadog feature flag named `claims-feature`).
- **Scope note:** `00-overview` and the member-api and web-frontend component docs list claims as out of scope. These are demo claims the member files and reads; there is no adjudication, EOB or payment flow.
- **Change:** JWT required; the member always comes from the token.
  | Method | Path | Body | Success |
  |---|---|---|---|
  | GET | `/members/me/claims` | | 200 `Claim[]` (newest `serviceDate` first) |
  | GET | `/members/me/claims/{id}` | | 200 `Claim` |
  | POST | `/members/me/claims` | `{ claimType, serviceDate, providerId?, providerName?, description, billedAmount }` | 201 `Claim` (status `submitted`) |
  `Claim` = `{ claimId, claimNumber, claimType, serviceDate (yyyy-MM-dd), description, billedAmount, allowedAmount, memberOwes, status, statusReason, submittedAt, updatedAt, provider: { providerId, type, name, practiceName, city, state, inNetwork } }`. An out-of-network claim has `providerId`, `type`, `practiceName`, `city` and `state` null.
- **Rules:** `serviceDate` not in the future (UTC) and within 365 days; `billedAmount` > 0, at most 100000, two decimals; `description` required, at most 500. With `providerId` the provider must exist (404) and match the claim type (`dental` → `dentist`, others the same name; 400). Without it `providerName` is required (at most 200). Another member's claim is 404.
- **Flag:** every claims route returns 404 `not_found` ("Claims are not available.") while `claims-feature` is off for the caller. The Member API evaluates it with Datadog Feature Flags (OpenFeature, `DD_FEATURE_FLAGS_CONFIGURATION_SOURCE=remote_config` through the Agent); the targeting key is the member id, the same key the browser uses. `FEATURE_FLAGS_SOURCE=static` with `FEATURE_FLAGS_ENABLED` (comma list) replaces Datadog for local runs and tests.
- **Transport:** under `/members/`, so the web frontend sends these over the Member API WebSocket.

## Launch order tip
Run api-shared and database agents first; once they merge, launch the remaining six in parallel, each in its own git worktree/branch, and merge in the order above.
