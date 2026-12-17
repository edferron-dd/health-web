# 01 - Architecture

```mermaid
flowchart LR
  B[Browser - React SPA] -->|HTTPS| ING[AKS Ingress NGINX]
  ING -->|/| WEB[web-frontend nginx static]
  ING -->|/api/v1/auth| AUTH[Auth.Api .NET]
  ING -->|/api/v1/members, /wellness| MEM[Member.Api .NET]
  ING -->|/api/v1/providers| PRV[Provider.Api .NET]
  ING -->|/api/v1/chat| BOT[chatbot-service Python]
  AUTH --> SQL[(Azure SQL)]
  MEM --> SQL
  PRV --> SQL
  BOT --> SQL
  BOT -->|tool calls, caller JWT| MEM
  BOT -->|tool calls, caller JWT| PRV
  BOT -->|egress HTTPS| ANT[Anthropic API]
  DD[Datadog Agent DaemonSet] -. traces/logs/metrics .- AUTH & MEM & PRV & BOT & WEB
```

## Decisions
- **No API gateway service.** The NGINX ingress does path routing; the browser sees one origin, so no CORS in production. Local dev uses Vite proxy.
- **One .NET solution, three service projects + shared library.** Separate deployables, separate agent ownership, shared code only in `Shared`.
- **Chatbot owns its own tables** (`chat_sessions`, `chat_messages`); all other data is read through the APIs using the caller's JWT, so authorization is enforced in one place.
- **Shared JWT secret** (HS256, symmetric) distributed as a Kubernetes secret. No certificates, no identity provider.
- **Database access:** .NET uses Dapper + `Microsoft.Data.SqlClient`; Python uses `pyodbc` (ODBC Driver 18). No ORM migrations; schema lives in `db/schema.sql`.

## Build order
1. `db/` (schema + seed) and `docs/02-contracts.md` frozen.
2. In parallel: Shared lib, Auth.Api, Member.Api, Provider.Api, web-frontend (mock server), infra.
3. chatbot-service (mock the two APIs until ready).
4. Integration, end-to-end smoke test, Datadog validation.
