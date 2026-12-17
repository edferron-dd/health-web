# Component: database

**Read:** 00-overview, 02-contracts, 06-seed-data, this file.

## Owns
`db/` (`schema.sql`, `seed/`).

## Responsibilities
- Maintain `db/schema.sql` exactly as the contract requires (change only via approved contract change requests).
- Maintain `db/seed/generate_seed.py` and regenerate `seed.sql`.
- Provide `db/Dockerfile.init` (based on `mcr.microsoft.com/mssql-tools`) with an entrypoint that waits for SQL, creates the `healthweb` database, runs schema then seed. Used by compose and the AKS `db-init` Job.
- Provide `db/verify.sql`: queries asserting row counts (plans=4, members=12, providers>=150, wellness_programs=10) and that `demo.member@example.com` exists.

## Acceptance criteria
- [ ] `schema.sql` runs twice without error (second run with ALLOW_RESET unset).
- [ ] Seed loads cleanly on SQL Server 2022 and Azure SQL.
- [ ] `verify.sql` passes.
- [ ] Zip codes 55374 and 55369 each have at least one provider of each of the four types within 5 miles.

## Out of scope
Migrations framework, stored procedures, ORMs.
