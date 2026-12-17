# 02 - Contracts (FROZEN before parallel work starts)

Changes only through `PLAN.md > Contract Change Requests`.

## Conventions
- JSON over HTTP, base path `/api/v1`, camelCase field names, ISO-8601 dates (`YYYY-MM-DD`) and UTC timestamps.
- Auth header: `Authorization: Bearer <JWT>`.
- Error body (all services, all non-2xx):
  ```json
  { "error": { "code": "validation_failed", "message": "Email is required", "traceId": "1234567890" } }
  ```
  Codes: `validation_failed` (400), `unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `internal` (500), `upstream_error` (502).
- `traceId` = Datadog trace id for the request when available.
- Public (no JWT): `POST /auth/register`, `POST /auth/login`, `GET /providers*`, `/healthz`, `/readyz`. Everything else requires a JWT.

## <a name="auth"></a>Demo authentication model
Intentionally simple. No certificates, no external IdP, no extra infrastructure.
- **Password storage:** PBKDF2-HMAC-SHA256, 100,000 iterations, 16-byte random salt, 32-byte hash. Stored as `pbkdf2$sha256$100000$<saltB64>$<hashB64>` in `credentials.password_hash`. (.NET: `Rfc2898DeriveBytes.Pbkdf2`.)
- **Token:** JWT, HS256, signed with `JWT_SIGNING_KEY` (shared env var, min 32 chars). Claims: `sub` (member id as string), `email`, `name`, `iat`, `exp` (8 hours). Issuer `healthweb-demo`, audience `healthweb-demo`.
- **Login rule (demo leniency):** the email must be a registered email. If env `DEMO_LENIENT_AUTH=true` (default in dev), **any non-empty password is accepted** for a registered email; if `false`, the password must match the stored hash. Unregistered emails always fail with 401.
- Every service validates the JWT locally with the shared key. No token introspection calls.

## Auth API  (`auth-api`)
| Method | Path | Body | Success |
|---|---|---|---|
| POST | `/auth/register` | `{ email, password, firstName, lastName, dob, zip, planId? }` | 201 `{ memberId, memberNumber, email }` |
| POST | `/auth/login` | `{ email, password }` | 200 `{ accessToken, tokenType:"Bearer", expiresIn: 28800, member: { memberId, firstName, lastName } }` |

Rules: email unique (409 `conflict`), password min 8 chars, `dob` in the past, `zip` 5 digits, `planId` defaults to plan `1`. Registration generates `memberNumber` (format `HW` + 9 digits), `groupNumber` from the plan, `effectiveDate` = first of the current month.

## Member API  (`member-api`) - JWT required
| Method | Path | Success |
|---|---|---|
| GET | `/members/me` | 200 `Member` |
| GET | `/members/me/id-card` | 200 `IdCard` |
| GET | `/wellness/programs?category=` | 200 `WellnessProgram[]` (each includes `enrolled: bool` for caller) |
| GET | `/wellness/programs/{id}` | 200 `WellnessProgram` |
| GET | `/wellness/enrollments` | 200 `Enrollment[]` |
| POST | `/wellness/programs/{id}/enroll` | 201 `Enrollment` (409 if already enrolled) |
| DELETE | `/wellness/programs/{id}/enroll` | 204 |

```jsonc
// Member
{ "memberId": 1, "memberNumber": "HW100000001", "firstName": "Alex", "lastName": "Rivera",
  "email": "demo.member@example.com", "dob": "1985-04-12", "zip": "55374",
  "plan": { "planId": 1, "name": "Choice PPO Gold", "type": "PPO" } }

// IdCard
{ "memberId": 1, "memberNumber": "HW100000001", "memberName": "Alex Rivera",
  "groupNumber": "GRP-88421", "planName": "Choice PPO Gold", "planType": "PPO",
  "effectiveDate": "2025-01-01",
  "rxBin": "610279", "rxPcn": "9999", "rxGroup": "HWRX01",
  "copays": { "primaryCare": 20, "specialist": 40, "urgentCare": 60, "emergencyRoom": 250 },
  "payerId": "87726", "memberServicesPhone": "1-800-555-0100",
  "providerServicesPhone": "1-800-555-0101" }

// WellnessProgram
{ "programId": 3, "name": "Walk 10K Challenge", "category": "Fitness",
  "description": "...", "durationWeeks": 8, "reward": "$50 gift card", "enrolled": false }

// Enrollment
{ "enrollmentId": 10, "programId": 3, "programName": "Walk 10K Challenge",
  "enrolledAt": "2025-06-01T14:03:00Z", "status": "active" }
```
Wellness categories: `Fitness`, `Nutrition`, `Mental Health`, `Preventive Care`, `Tobacco Cessation`, `Sleep`.

## Provider API  (`provider-api`) - public
| Method | Path | Success |
|---|---|---|
| GET | `/providers?type=&zip=&radius=&specialty=&name=&acceptingNew=&page=&pageSize=` | 200 `ProviderSearchResult` |
| GET | `/providers/{id}` | 200 `Provider` |
| GET | `/providers/specialties?type=` | 200 `string[]` |

- `type` required: `medical` \| `dentist` \| `vision` \| `pharmacy`.
- `zip` required for distance sort; resolved via `zip_codes` table (404 `not_found` with message if unknown ZIP). `radius` miles, default 25, max 100. Distance via haversine on `zip_codes` lat/lng vs provider lat/lng. Sort by distance ascending.
- `name` is a case-insensitive contains match; `specialty` exact match. `pageSize` default 20, max 50.

```jsonc
// ProviderSearchResult
{ "total": 37, "page": 1, "pageSize": 20, "items": [ /* Provider[] */ ] }

// Provider
{ "providerId": 42, "type": "dentist", "name": "Dr. Priya Nair, DDS",
  "practiceName": "Northstar Family Dental", "specialty": "General Dentistry",
  "address": "123 Main St", "city": "Rogers", "state": "MN", "zip": "55374",
  "phone": "763-555-0142", "latitude": 45.1888, "longitude": -93.5533,
  "distanceMiles": 1.4, "acceptingNewPatients": true, "networkTier": "Tier 1",
  "hours": "Mon-Fri 8am-5pm", "open24Hours": false }
```
Pharmacies: `specialty` is `Retail` / `Mail Order` / `Specialty`; `open24Hours` meaningful.

## Chatbot service  (`chatbot-service`) - JWT required
| Method | Path | Notes |
|---|---|---|
| POST | `/chat` | Request `{ sessionId?: string, message: string }`. Response `text/event-stream`. |
| GET | `/chat/sessions/{sessionId}` | 200 `{ sessionId, messages: [{ role, content, createdAt }] }` (own sessions only) |
| DELETE | `/chat/sessions/{sessionId}` | 204 |

SSE events (`event:` name, `data:` JSON):
```
event: session   data: {"sessionId":"..."}
event: token     data: {"text":"Here are "}
event: tool_call data: {"name":"search_providers","status":"started"|"completed"|"failed"}
event: done      data: {"stopReason":"end_turn","usage":{"inputTokens":812,"outputTokens":143}}
event: error     data: {"code":"upstream_error","message":"..."}
```
Tools exposed to the model (implemented by chatbot via HTTP calls with the caller's JWT):
| Tool | Input schema | Calls |
|---|---|---|
| `get_member_profile` | `{}` | `GET /members/me` |
| `get_id_card` | `{}` | `GET /members/me/id-card` |
| `search_providers` | `{ type, zip, radius?, specialty?, name?, acceptingNew? }` | `GET /providers` |
| `list_wellness_programs` | `{ category? }` | `GET /wellness/programs` |
| `enroll_in_wellness_program` | `{ programId }` | `POST .../enroll` (model must ask the user to confirm first) |

## Database
Source of truth: `db/schema.sql`. Tables: `plans`, `members`, `credentials`, `zip_codes`, `providers`, `wellness_programs`, `enrollments`, `chat_sessions`, `chat_messages`. Seed: `db/seed/seed.sql` (generated, see `06-seed-data.md`).

## Environment variables (shared names)
`JWT_SIGNING_KEY`, `JWT_ISSUER=healthweb-demo`, `JWT_AUDIENCE=healthweb-demo`, `DEMO_LENIENT_AUTH`, `SQL_CONNECTION_STRING` (.NET), `SQL_ODBC_CONNECTION_STRING` (Python), `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `MEMBER_API_URL`, `PROVIDER_API_URL`, `DD_ENV`, `DD_SERVICE`, `DD_VERSION`, `DD_AGENT_HOST`.
