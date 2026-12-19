# 04 - Observability (Datadog)

## Unified service tagging (every workload)
`DD_ENV`, `DD_SERVICE`, `DD_VERSION`; same values on container labels. The deployed demo uses `env:demo` everywhere (pods, Agent host tags, RUM). Container log annotations set `source` and `service` on every pod's logs.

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
- **Browser:** `@datadog/browser-rum` + `@datadog/browser-logs` + `@datadog/browser-rum-react` (`reactPlugin({ router: true })`; `Routes` from `@datadog/browser-rum-react/react-router-v7` names each RUM view after its route pattern; the plugin's `ErrorBoundary` reports render errors).
- **WebSocket in RUM:** the SDK does not see socket frames, so each Member API socket request is a manual RUM resource (`startResource`/`stopResource`, `@context.transport:websocket`, URL `ws(s)://<host><path>`) carrying the 64-bit trace id the browser sent in the frame; the server continues that trace, so the resource opens its APM trace. The connection is a resource too (status 101), with `websocket.open` / `websocket.close` actions and RUM errors on socket failures.
- **Browser (fetch):** `allowedTracingUrls` set to the site origin so RUM traces link to backend traces. Session replay on in dev. Config via `VITE_DD_APPLICATION_ID`, `VITE_DD_CLIENT_TOKEN`, `VITE_DD_SITE`.
- **LLM Observability (Agent Observability):** chatbot runs with `DD_LLMOBS_ENABLED=1`, `DD_LLMOBS_ML_APP=healthweb-chatbot`, sent through the node Agent. ddtrace's Anthropic integration records `llm` spans; the app adds an `agent` span per chat turn (with `session_id` = chat session) and a `tool` span per tool call. These sit inside the APM trace, so a RUM resource → chatbot APM trace → LLM Observability trace is one chain.
- **SQL:** DBM optional; at minimum, APM database spans via tracer.
- **Kubernetes / infrastructure:** Agent DaemonSet + Cluster Agent with kube-state-metrics core, events, Orchestrator Explorer, process and container collection, all-container logs, and the `nginx_ingress_controller` check on the ingress controller.

## Logging rules
JSON, one line per event. Fields: `timestamp, level, message, service, env, version, dd.trace_id, dd.span_id, route, status, duration_ms`.
Never log passwords, tokens, API keys, full message bodies from chat. Member identifiers are logged as `member_id` (integer). The one exception is the sign-in username (the member's email, synthetic in this demo): it is the RUM user (`usr.id`, `usr.name`, `usr.email`, `usr.username`) after login and `usr.name` on login events.

**Log level.** Every service reads `LOG_LEVEL` (verbose/trace, debug, info, warning, error; default info). The chart sets it from `global.logLevel`, which is `verbose` for the demo. In .NET, verbose is Serilog's `Verbose` (written as `"level":"verbose"`); `Microsoft.*` and `System.*` stay at information and `Microsoft.AspNetCore` at warning, so verbose adds application detail rather than framework noise. The chatbot adds a `VERBOSE` level (5) below `DEBUG`. Datadog maps a `verbose` status to debug severity.

**Event logs.** Each carries `evt.name` and `evt.outcome`:
- Login (Auth API and browser): `auth.login.attempt` (info), `auth.login.success` (info), `auth.login.failure` (warn; the API adds `FailureReason`: `unknown_user`, `invalid_password` or `invalid_request`).
- Appointments (Member API and browser): `appointment.{schedule|reschedule|cancel}.{attempt|success|failure}`. Successes carry the appointment, provider and start time; failures carry the error code and message.
- RUM view changes (browser): `rum.view.change` with `view.url_path` and `view.previous_url_path`, sent with the `verbose` status. The Browser Logs SDK only sends its own statuses, so these go out at debug and `beforeSend` sets `status: verbose`. The browser logger level is debug.

## Error Tracking
- **Browser (RUM):** uncaught errors, unhandled promise rejections, console errors, React render errors (`ErrorBoundary`) and WebSocket failures are RUM errors. API failures the UI catches are also reported (`reportError`, from the React Query caches), but only 5xx answers and network failures, not expected 4xx answers. The build writes hidden source maps. `deploy-dev.yml` builds the bundle on the runner in the Git checkout and runs `datadog-ci sourcemaps upload` there (service `healthweb-web`, version = commit SHA, prefix `/assets`), so the maps carry repository URL and commit for source code links. It then deletes the maps, and the image serves that same `dist/` (Dockerfile target `prebuilt`, which refuses a `dist/` that still has maps). Local `docker compose` builds use the default target, which builds in the image and uploads nothing.
- **Backends:** APM Error Tracking groups spans that end in error. Error logs carry `error.kind`, `error.message` and `error.stack` (.NET formatter, and the chatbot's `observability.log(..., exc=...)`), which Logs Error Tracking groups once it is enabled in the org.
- **RUM remote configuration:** `VITE_DD_REMOTE_CONFIGURATION_ID` (GitHub variable) sets `remoteConfiguration.id`; the SDK applies the cached configuration and refreshes it in the background.

## Feature flags
- **Flag:** `claims-feature` (Boolean) gates the claims pages and `/members/me/claims`. Create it in Datadog Feature Flags with the Client and Server distribution channels and enable it in env `demo`.
- **Browser:** `@datadog/openfeature-browser` with the RUM application id and client token; evaluations are tied to RUM sessions. Targeting key = member id (`anonymous` before sign-in), plus `member_id`, `email`, `signed_in`.
- **Member API:** `Datadog.FeatureFlags.OpenFeature` reads flag configuration from the Agent's Remote Configuration (`DD_FEATURE_FLAGS_CONFIGURATION_SOURCE=remote_config`). Targeting key = member id from the JWT. Each evaluation logs at debug with the variant and reason.
- **Logs:** `claim.submit.attempt`, `claim.submit.success` and `claim.submit.failure` (`evt.name`) from the browser and the Member API.

## Custom metrics (DogStatsD)
| Metric | Type | Tags |
|---|---|---|
| `healthweb.auth.register` / `.login` | count | `result:success|failure` |
| `healthweb.provider.search` | count + distribution of results | `type`, `has_zip` |
| `healthweb.wellness.enroll` | count | `program_id` |
| `healthweb.appointment.scheduled` / `.rescheduled` / `.cancelled` | count | `provider_type` |
| `healthweb.member.profile_updated` | count | |
| `healthweb.claim.submitted` | count | `claim_type`, `network:in_network|out_of_network` |
| `healthweb.auth.password_change` | count | `result:success|failure` |
| `healthweb.chat.llm.latency_ms` | distribution | `model` |
| `healthweb.chat.tokens.input` / `.output` | count | `model` |
| `healthweb.chat.tool_calls` | count | `tool`, `result` |
| `healthweb.chat.first_token_ms` | distribution | `model` |

## Chatbot spans
`chat.request` (root) > `llm.call` (tags: model, input/output tokens, stop_reason) > `tool.<name>` (tags: status). Trace context must be propagated to Member/Provider API calls (W3C `traceparent` + Datadog headers; ddtrace does this for `httpx`).

## CI Visibility (GitHub Actions)
- **Test Optimization:** `.github/workflows/ci.yml` reports every test run agentless to Datadog with `env:ci` and `service:healthweb-<component>`. .NET and JS use `datadog/test-visibility-github-action@v3`; JS loads the tracer through `NODE_OPTIONS` on the test step only. The chatbot already depends on `ddtrace`, so it runs pytest with `--ddtrace`. The Datadog steps run only when the `DD_API_KEY` repository secret is set.
- **Pipeline Visibility:** workflow, job and step runs for `ci` and `deploy-dev` come from the Datadog GitHub App with `Actions: Read`. Install it from the GitHub integration tile, then enable the repository under Software Delivery > CI Visibility > Add a Pipeline Provider > GitHub. Nothing in the repo is needed.

## Kubernetes Autoscaling
Datadog Kubernetes Autoscaling is enabled on the cluster (`infra/helm/datadog/values.yaml`): `datadog.autoscaling.workload.enabled`, Remote Configuration, unbundled Kubernetes events, `tagCardinality: orchestrator`, OOM kill detection, and the Cluster Agent Admission Controller. Workload recommendations show under Containers > Kubernetes Autoscaling; enabling one creates a `DatadogPodAutoscaler` that the Cluster Agent applies.

The Cluster Agent then owns each Deployment's `.spec.replicas` through the scale subresource, so the healthweb chart leaves `replicas` out while `datadogAutoscaling.enabled` is true (the default). Rendering it makes Helm's server-side apply fail with a field conflict against `datadog-cluster-agent`. Set it to false to go back to the per-service `replicas` values.

## SLOs and monitors (create as code in `infra/datadog/`)
- API availability 99.5%, p95 latency < 500 ms.
- Chat first token p95 < 2 s; chat error rate < 2%.
- Monitor: LLM token spend anomaly; monitor: login failure spike.

## Acceptance criteria
- [ ] One RUM session links to APM traces for auth, member, provider, chatbot.
- [ ] Logs show `dd.trace_id` and pivot to the trace.
- [ ] All metrics above appear.
