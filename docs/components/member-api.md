# Component: Member.Api (.NET)

**Read:** 00-overview, 02-contracts (Member API), 04-observability, api-shared, this file.

## Owns
`apps/api/src/Member.Api/`, `apps/api/tests/Member.Api.Tests/`.

## Responsibilities
- Implement every endpoint in the contract's Member API section. All require a JWT; `member_id` comes only from the token `sub`, never from the request.
- ID card: join `members` with `plans`; `memberName` = first + last.
- Wellness list includes `enrolled` for the caller. Enroll returns 409 when already enrolled; delete is idempotent (204).
- Metric `healthweb.wellness.enroll`.
- Appointments (`AppointmentEndpoints.cs`, CR-MEMBER-APPOINTMENTS-1): list, view, schedule, reschedule and delete the caller's appointments with in-network providers. Metrics `healthweb.appointment.scheduled|rescheduled|cancelled`.
- Profile update `PUT /members/me` (CR-MEMBER-PROFILE-1): name, email, ZIP, optional phone.
- WebSocket gateway `GET /api/v1/members/ws` (`MemberSocket.cs`, see CR-MEMBER-WS-1 in `docs/PLAN.md`): each frame is replayed against this service's own HTTP routes over loopback (`MEMBER_SOCKET_LOOPBACK_URL`, default `http://127.0.0.1:8080`), so auth and validation are identical. Each frame gets a `websocket.request` span continuing the browser's trace headers.

## Acceptance criteria
- [ ] A member cannot read or modify another member's data.
- [ ] `/members/me/id-card` for member 1 matches seeded plan values.
- [ ] Enroll/unenroll round trip works; `enrolled` flag updates.
- [ ] Contract tests pass against seeded DB.

## Out of scope
Claims, benefits calculation, PDF generation (printing is browser-side).
