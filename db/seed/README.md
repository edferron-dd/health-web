# Seeding

```bash
# regenerate (optional; seed.sql is committed)
python3 generate_seed.py > seed.sql

# load into a local SQL Server container
sqlcmd -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -Q "IF DB_ID('healthweb') IS NULL CREATE DATABASE healthweb"
sqlcmd -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -d healthweb -v ALLOW_RESET=true -i ../schema.sql
sqlcmd -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -d healthweb -i seed.sql
```

Azure SQL: use `-S <server>.database.windows.net -d healthweb -U <admin> -P <pw>` (drop `-C`). Demo login: `demo.member@example.com` / `Demo1234!`.
