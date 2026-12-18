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
