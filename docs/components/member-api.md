# Component: Member.Api (.NET)

**Read:** 00-overview, 02-contracts (Member API), 04-observability, api-shared, this file.

## Owns
`apps/api/src/Member.Api/`, `apps/api/tests/Member.Api.Tests/`.

## Responsibilities
- Implement every endpoint in the contract's Member API section. All require a JWT; `member_id` comes only from the token `sub`, never from the request.
- ID card: join `members` with `plans`; `memberName` = first + last.
- Wellness list includes `enrolled` for the caller. Enroll returns 409 when already enrolled; delete is idempotent (204).
- Metric `healthweb.wellness.enroll`.

## Acceptance criteria
- [ ] A member cannot read or modify another member's data.
- [ ] `/members/me/id-card` for member 1 matches seeded plan values.
- [ ] Enroll/unenroll round trip works; `enrolled` flag updates.
- [ ] Contract tests pass against seeded DB.

## Out of scope
Claims, benefits calculation, PDF generation (printing is browser-side).
