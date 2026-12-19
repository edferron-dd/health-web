# Component: web-frontend (React)

**Read:** 00-overview, 02-contracts, 04-observability (RUM section), 05-design-system, this file.

## Owns
`apps/web-frontend/` (Vite, React 18, TypeScript, React Router, TanStack Query; plain CSS with the token file, no heavy UI kit needed; Dockerfile: build then serve with nginx on port 8080).

## Pages and routes
| Route | Page | Auth |
|---|---|---|
| `/` | Home (logged-out hero / logged-in dashboard). Signed out, the "Care near you", "Digital ID card" and "Wellness rewards" cards go to `/login`, which then continues to `/find-care/medical`, `/id-card` or `/wellness` | no |
| `/register`, `/login` | Forms with validation per contract | no |
| `/find-care/:type` | `medical`, `dentist`, `vision`, `pharmacy` tabs with search form and results (ZIP defaults to the member's ZIP when logged in). A ZIP outside the service area shows "The nearest ZIP codes are" with up to three ZIPs from `/providers/nearest-zips` | no |
| `/id-card` | Front/back flip, print stylesheet | yes |
| `/wellness` | Program cards with category filter, enroll/unenroll, enrolled badge | yes |
| `/appointments` | Upcoming and past appointments; reschedule, cancel (with confirmation) or delete | yes |
| `/appointments/new?providerId=` | Book a visit with a provider from Find care (Book appointment on each non-pharmacy card) | yes |
| `/appointments/:id/edit` | Change the date, time or reason | yes |
| `/claims` | Claims with status, network and amounts, plus totals. Shown only while the `claims-feature` flag is on (nav link and dashboard card too); otherwise the claims routes render Not found | yes |
| `/claims/new` | File a claim: type, date of service, in-network provider from past appointments or another provider by name, description, amount | yes |
| `/claims/:id` | One claim in full, with the status reason | yes |
| `/me` | Profile with Edit profile (name, email, phone, ZIP) and Reset password | yes |

## Responsibilities
- Datadog theme and logo exactly per `05-design-system.md` (tokens in `src/theme/tokens.css`).
- API client in `src/api/` with typed models mirroring the contract; stores the JWT in memory plus `sessionStorage` (demo-grade); redirects to `/login` on 401.
- **Member API over WebSocket** (`src/api/memberSocket.ts`): profile, ID card and wellness calls share one socket to `/api/v1/members/ws` (lazy connect, reconnect on next call, 15 s request timeout). Auth, providers and chat stay on fetch/SSE. Errors raise the same `ApiError` as fetch.
- **Chat widget** (`src/chat/`): floating button, panel, SSE streaming via `fetch` + `ReadableStream` (POST body, so not `EventSource`), renders tokens incrementally, tool-call status chips, "New chat" button, restores last session via `GET /chat/sessions/{id}`. Mounted on every page; when signed out the panel shows a sign-in / register prompt and makes no API calls.
- **Feature flags** (`src/flags.ts`, `src/components/FeatureGate.tsx`): OpenFeature with the Datadog provider (`@datadog/openfeature-browser`, same application id and client token as RUM). The context targets the member id after sign-in. `VITE_FEATURE_FLAGS_ENABLED` (comma list) swaps in local flags for the mock server and local builds; with neither, flags read their default (off).
- Datadog RUM + logs initialization in `src/observability.ts` from `VITE_DD_*` env; set user id (member id only) after login; skip init if the env vars are absent.
- **Develop against a mock server** (`apps/web-frontend/mock/`, e.g. MSW or a tiny Express server) implementing the contract until real APIs exist. Vite dev proxy forwards `/api` to `VITE_API_BASE` (default `http://localhost:8081`).
- Accessibility per design doc; responsive down to 360px.

## Acceptance criteria
- [ ] Register, login, ID card, dentist search by ZIP, wellness enroll all work against the mock and the real APIs.
- [ ] Chat streams visibly token by token; tool chips appear during lookups.
- [ ] No hard-coded colors outside `tokens.css`.
- [ ] Footer demo disclaimer present on every page.
- [ ] Lighthouse accessibility score >= 90; `npm run build` and `npm test` (Vitest + Testing Library) pass.

## Out of scope
SSR, i18n, real payments, claims adjudication.
