#!/bin/bash
# Waits for SQL Server, creates the database, then applies schema, seed and verify.
set -euo pipefail

: "${MSSQL_SA_PASSWORD:?MSSQL_SA_PASSWORD is required}"
export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"

SQL_SERVER="${SQL_SERVER:-mssql}"
SQL_USER="${SQL_USER:-sa}"
SQL_DATABASE="${SQL_DATABASE:-healthweb}"
ALLOW_RESET="${ALLOW_RESET:-false}"
WAIT_SECONDS="${WAIT_SECONDS:-120}"

case "$ALLOW_RESET" in
  true|false) ;;
  *) echo "db-init: ALLOW_RESET must be 'true' or 'false'" >&2; exit 1 ;;
esac

sql() { sqlcmd -S "$SQL_SERVER" -U "$SQL_USER" -C -b "$@"; }

deadline=$((SECONDS + WAIT_SECONDS))
until sql -d master -Q "SELECT 1" >/dev/null 2>&1; do
  if (( SECONDS >= deadline )); then
    echo "db-init: SQL Server at $SQL_SERVER not reachable after ${WAIT_SECONDS}s" >&2
    exit 1
  fi
  sleep 2
done
echo "db-init: SQL Server reachable at $SQL_SERVER"

# sys.databases, not DB_ID(): on Azure SQL, DB_ID() in master does not see user databases,
# so the CREATE would run against a database Terraform already created and fail with Msg 1801.
sql -d master -Q "IF NOT EXISTS (SELECT 1 FROM sys.databases WHERE name = N'$SQL_DATABASE') CREATE DATABASE [$SQL_DATABASE];"

# This sqlcmd build has no -v option, so ALLOW_RESET is defined in-script.
schema_run="$(mktemp)"
{ printf ':setvar ALLOW_RESET %s\n' "$ALLOW_RESET"; cat /db/schema.sql; } > "$schema_run"
echo "db-init: applying schema (ALLOW_RESET=$ALLOW_RESET)"
sql -d "$SQL_DATABASE" -i "$schema_run"
rm -f "$schema_run"

echo "db-init: applying seed"
sql -d "$SQL_DATABASE" -i /db/seed.sql

echo "db-init: verifying"
sql -d "$SQL_DATABASE" -i /db/verify.sql
echo "db-init: done"
