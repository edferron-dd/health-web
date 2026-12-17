# 06 - Seed data

Everything is synthetic. Seed files live in `db/seed/` and are consumed by the `db-init` job and local docker compose.

## Files
| File | Purpose |
|---|---|
| `db/schema.sql` | T-SQL DDL (idempotent drop/create guarded for dev) |
| `db/seed/generate_seed.py` | Deterministic generator (fixed random seed, stdlib only) |
| `db/seed/seed.sql` | Generated output, committed so no tooling is needed to seed |
| `db/seed/README.md` | How to regenerate and load |

## Contents
| Table | Rows | Notes |
|---|---|---|
| `plans` | 4 | Choice PPO Gold, Choice PPO Silver, Navigate HMO, Value EPO |
| `zip_codes` | ~15 | Twin Cities metro (incl. Rogers 55374, Maple Grove 55369) + Chicago, Dallas, Phoenix, Atlanta |
| `members` + `credentials` | 12 | Demo login below |
| `providers` | ~180 | medical, dentist, vision, pharmacy per ZIP, fictional names/practices, phone numbers in the fictional `555-01xx` range |
| `wellness_programs` | 10 | Across all six categories |
| `enrollments` | 6 | A few seeded members enrolled |

## Demo logins
All seeded members use password `Demo1234!`. With `DEMO_LENIENT_AUTH=true`, any password works for these emails.
- `demo.member@example.com` (member id 1, ZIP 55374, plan 1) - primary demo user
- `jordan.lee@example.com`, `sam.patel@example.com`, ... (see generated file)

## Rules
- No real names of businesses, real pharmacy chains, or real NPI numbers.
- Re-running the seed must be safe: seed script clears seeded tables first (dev only).
- Password hashes use the format in `02-contracts.md#auth`; generator must compute them with `hashlib.pbkdf2_hmac('sha256', ..., 100000)`.
