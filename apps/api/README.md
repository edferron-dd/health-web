# HealthWeb API

.NET 8 minimal API solution for the demo member portal. All data is synthetic.

Projects:

| Project | Purpose |
|---|---|
| `src/Shared` | Error contract, JWT auth, `CurrentMember`, `PasswordHasher`, SQL connection factory, Serilog JSON logging, DogStatsD metrics, `/healthz` and `/readyz` |
| `src/Auth.Api` | Auth service (`healthweb-auth-api`) |
| `src/Member.Api` | Member service (`healthweb-member-api`) |
| `src/Provider.Api` | Provider service (`healthweb-provider-api`) |
| `tests/*.Tests` | xUnit tests for each project above |

## Configuration

All configuration comes from environment variables. Nothing is read from committed files.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `JWT_SIGNING_KEY` | yes | none | HS256 key, at least 32 characters. Startup fails if missing or short. |
| `JWT_ISSUER` | no | `healthweb-demo` | Expected `iss` claim |
| `JWT_AUDIENCE` | no | `healthweb-demo` | Expected `aud` claim |
| `SQL_CONNECTION_STRING` | yes | none | Azure SQL / SQL Server connection string. Startup fails if missing. |
| `DD_SERVICE` | no | per service, e.g. `healthweb-auth-api` | Datadog unified service tag |
| `DD_ENV` | no | `dev` | Datadog unified env tag |
| `DD_VERSION` | no | `0.0.0-dev` | Datadog unified version tag |
| `DD_AGENT_HOST` | no | `127.0.0.1` | DogStatsD host (UDP 8125) |

## Endpoints

- `GET /healthz` returns `200 {"status":"ok"}` and does not require a token.
- `GET /readyz` opens a connection and runs `SELECT 1` with a 3-second timeout. It returns `200 {"status":"ready"}` on success and `503` with the error envelope on failure.

Every endpoint requires a valid bearer token by default (fallback policy). A route that should be public must opt out with `.AllowAnonymous()`. Errors use the contract envelope:

```json
{ "error": { "code": "unauthorized", "message": "Authentication is required.", "traceId": null } }
```

## Build, test, lint

Run from `apps/api`:

```sh
make build SERVICE=auth-api      # also: member-api, provider-api, shared
make test  SERVICE=auth-api
make lint  SERVICE=auth-api
```

On machines that only have the .NET 11 SDK installed, net8 test assemblies need roll-forward:

```sh
DOTNET_ROLL_FORWARD=Major make test SERVICE=auth-api
```

## Containers

Each service has a multi-stage Dockerfile at `src/<Service>.Api/Dockerfile`. The build context is `apps/api`, so the Shared project is copied in alongside the service. Images run as a non-root user and listen on port 8080.

```sh
docker build -f src/Auth.Api/Dockerfile -t healthweb-auth-api .

docker run --rm -p 8080:8080 \
  -e JWT_SIGNING_KEY="$JWT_SIGNING_KEY" \
  -e SQL_CONNECTION_STRING="$SQL_CONNECTION_STRING" \
  -e DD_ENV=dev -e DD_VERSION=0.0.0-dev \
  healthweb-auth-api
```

Do not bake secrets into images. Pass `JWT_SIGNING_KEY` and `SQL_CONNECTION_STRING` at runtime.

## Data access networking

`Microsoft.Data.SqlClient` 7.1.2 uses its managed network stack on Linux and macOS by default, so no native SNI library is needed in the container. `Directory.Build.props` also sets `Switch.Microsoft.Data.SqlClient.UseManagedNetworkingOnWindows=true` in each app's `runtimeconfig.json`, so Windows development uses the same managed path. The readiness success path was verified against Azure SQL Edge on linux/arm64.

Do not move back to 8.0.0 without checking its package layout: it has no `net8.0` build, so net8 apps fall back to a Windows-only `netstandard2.0` build and fail on Linux with `PlatformNotSupportedException`.
