# 04 - Observability (Datadog)

## Unified service tagging (every workload)
`DD_ENV` (dev|staging|prod), `DD_SERVICE`, `DD_VERSION`; same values on container labels.

| Component | `DD_SERVICE` |
|---|---|
| Frontend (RUM) | `healthweb-web` |
| Auth API | `healthweb-auth-api` |
| Member API | `healthweb-member-api` |
| Provider API | `healthweb-provider-api` |
| Chatbot | `healthweb-chatbot` |

## Instrumentation
- **.NET:** Datadog .NET tracer (`Datadog.Trace.Bundle` or auto-instrumentation init container), `DD_LOGS_INJECTION=true`, Serilog JSON console output.
- **Python:** `ddtrace-run uvicorn ...`, `DD_LOGS_INJECTION=true`, `structlog` or stdlib JSON logs.
- **Browser:** `@datadog/browser-rum` + `@datadog/browser-logs`. `allowedTracingUrls` set to the site origin so RUM traces link to backend traces. Session replay on in dev. Config via `VITE_DD_APPLICATION_ID`, `VITE_DD_CLIENT_TOKEN`, `VITE_DD_SITE`.
- **SQL:** DBM optional; at minimum, APM database spans via tracer.

## Logging rules
JSON, one line per event. Fields: `timestamp, level, message, service, env, version, dd.trace_id, dd.span_id, route, status, duration_ms`.
Never log passwords, tokens, API keys, full message bodies from chat. Member identifiers logged as `member_id` (integer) only.

## Custom metrics (DogStatsD)
| Metric | Type | Tags |
|---|---|---|
| `healthweb.auth.register` / `.login` | count | `result:success|failure` |
| `healthweb.provider.search` | count + distribution of results | `type`, `has_zip` |
| `healthweb.wellness.enroll` | count | `program_id` |
| `healthweb.chat.llm.latency_ms` | distribution | `model` |
| `healthweb.chat.tokens.input` / `.output` | count | `model` |
| `healthweb.chat.tool_calls` | count | `tool`, `result` |
| `healthweb.chat.first_token_ms` | distribution | `model` |

## Chatbot spans
`chat.request` (root) > `llm.call` (tags: model, input/output tokens, stop_reason) > `tool.<name>` (tags: status). Trace context must be propagated to Member/Provider API calls (W3C `traceparent` + Datadog headers; ddtrace does this for `httpx`).

## SLOs and monitors (create as code in `infra/datadog/`)
- API availability 99.5%, p95 latency < 500 ms.
- Chat first token p95 < 2 s; chat error rate < 2%.
- Monitor: LLM token spend anomaly; monitor: login failure spike.

## Acceptance criteria
- [ ] One RUM session links to APM traces for auth, member, provider, chatbot.
- [ ] Logs show `dd.trace_id` and pivot to the trace.
- [ ] All metrics above appear.
