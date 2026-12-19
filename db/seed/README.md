# Seeding

`seed.sql` is committed, so no tooling is needed to load it. Normal local use goes through compose:

```bash
# from the repo root; needs infra/local/.env (copy .env.example and set MSSQL_SA_PASSWORD)
docker compose -f infra/local/docker-compose.yml up
```

`db-init` waits for SQL Server, creates `healthweb`, applies `schema.sql` (reset only if `ALLOW_RESET=true`), applies `seed.sql`, then runs `verify.sql`. The seed clears its own tables first, so re-running is safe.

Regenerate the seed after editing `generate_seed.py`:

```bash
python3 generate_seed.py > seed.sql
```

Demo login: `demo.member@example.com` / `Demo1234!` (any password works when `DEMO_LENIENT_AUTH=true`).

The demo member also gets two upcoming appointments (7 and 21 days after the seed loads) with providers in 55374, and five claims, one in each status (paid, approved, denied, in review, submitted), dated back from the load.

## ZIP codes

115 ZIPs: the original 15 plus 20 more for each state already in the seed (MN, IL, TX, AZ, GA), picked near each state's first city with their own GeoNames centroid (CC BY 4.0). Every ZIP gets 12 providers (4 medical, 3 dentist, 2 vision, 3 pharmacy). New ZIPs are appended to `ZIPS` so the providers for earlier ZIPs stay identical.

When `db/` changes, `deploy-dev` re-runs the db-init hook, which reloads the seed: members who registered on the deployed site and enrollment changes are reset.
