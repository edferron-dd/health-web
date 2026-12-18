# Component: Provider.Api (.NET)

**Read:** 00-overview, 02-contracts (Provider API), 04-observability, api-shared, this file.

## Owns
`apps/api/src/Provider.Api/`, `apps/api/tests/Provider.Api.Tests/`.

## Responsibilities
- Implement `/providers`, `/providers/{id}`, `/providers/specialties` per contract. Public (no JWT required, but accept and ignore one).
- Distance: haversine in SQL (or in C# after a bounding-box prefilter on lat/lng using the radius). Look up ZIP in `zip_codes`; unknown ZIP returns 404 `not_found` with a helpful message.
- `/providers/nearest-zips?zip=&limit=` (CR-PROVIDER-NEAREST-ZIPS-1): up to `limit` (default 3, max 10) known ZIPs closest by ZIP number to one that is not in `zip_codes`.
- Validate `type`; clamp `radius` (default 25, max 100) and `pageSize`.
- Parameterized queries only.
- Metric `healthweb.provider.search`.

## Acceptance criteria
- [ ] `type=dentist&zip=55374&radius=10` returns seeded dentists sorted by distance.
- [ ] Name and specialty filters work; `acceptingNew=true` filters correctly.
- [ ] `total` and paging are correct.
- [ ] p95 under 200 ms on seeded data.

## Out of scope
Geocoding of street addresses, ratings, appointments.
