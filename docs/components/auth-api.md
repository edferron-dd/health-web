# Component: Auth.Api (.NET)

**Read:** 00-overview, 02-contracts (Auth section + error conventions), 04-observability, api-shared, this file.

## Owns
`apps/api/src/Auth.Api/`, `apps/api/tests/Auth.Api.Tests/`, `apps/auth-api.Dockerfile` (or Dockerfile inside project).

## Responsibilities
- `POST /api/v1/auth/register` and `POST /api/v1/auth/login` exactly per contract.
- Registration inserts `members` + `credentials` in one transaction; generates `member_number` (`HW` + 9 digits, next after max), `effective_date` = first of current month.
- Login follows the demo rule: email must exist; password checked only when `DEMO_LENIENT_AUTH=false`.
- Issue HS256 JWT (8h) with claims `sub`, `email`, `name`.
- `POST /api/v1/auth/password` (CR-AUTH-PASSWORD-1): signed-in member changes their password; same leniency rule as login for the current password.
- Metrics `healthweb.auth.register`, `healthweb.auth.login`, `healthweb.auth.password_change` (see 04).

## Dependencies
`Shared`, SQL database (use local compose SQL; seed data provides demo user).

## Acceptance criteria
- [ ] Register then login works; duplicate email returns 409.
- [ ] Seeded `demo.member@example.com` logs in with `Demo1234!`; wrong password fails only when lenient mode is off.
- [ ] Unknown email returns 401 in both modes.
- [ ] Token validates in Member.Api and the chatbot (shared key).
- [ ] No password or token appears in logs.

## Out of scope
Refresh tokens, password reset, email verification, lockout.
