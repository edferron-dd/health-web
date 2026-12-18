#!/usr/bin/env bash
# End-to-end smoke test for the local stack. Exits nonzero on the first failed check.
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:${GATEWAY_PORT:-8080}}"
WAIT_SECONDS="${WAIT_SECONDS:-120}"
ZIP="55374"
PASSWORD="SmokeTest-123"
PROGRAM_NAME="Walk 10K Challenge"

for cmd in curl jq; do
  command -v "$cmd" >/dev/null || { echo "missing dependency: $cmd" >&2; exit 2; }
done

RESP_FILE="$(mktemp)"
SSE_FILE="$(mktemp)"
trap 'rm -f "$RESP_FILE" "$SSE_FILE"' EXIT

STATUS=""

# request METHOD PATH [JSON_BODY] [BEARER_TOKEN]; sets STATUS and RESP_FILE. Never fails the script itself.
request() {
  local method="$1" path="$2" body="${3:-}" token="${4:-}"
  local -a args=(-sS -o "$RESP_FILE" -w '%{http_code}' -X "$method" "$BASE_URL$path" -H 'Accept: application/json')
  [[ -n "$body" ]] && args+=(-H 'Content-Type: application/json' --data "$body")
  [[ -n "$token" ]] && args+=(-H "Authorization: Bearer $token")
  STATUS="$(curl "${args[@]}")" || STATUS="000"
}

pass() { printf 'PASS  %s\n' "$1"; }

fail() {
  printf 'FAIL  %s\n' "$1" >&2
  exit 1
}

expect_status() {
  if [[ "$STATUS" == "$2" ]]; then
    pass "$1"
  else
    fail "$1 (HTTP $STATUS, expected $2): $(head -c 300 "$RESP_FILE")"
  fi
}

deadline=$((SECONDS + WAIT_SECONDS))
until request GET "/api/v1/providers/specialties?type=dentist" && [[ "$STATUS" == "200" ]]; do
  (( SECONDS < deadline )) || fail "stack ready within ${WAIT_SECONDS}s (last HTTP $STATUS)"
  sleep 2
done
pass "stack ready (dentist specialties reachable)"

EMAIL="smoke-$(date +%s)-$RANDOM@example.com"

request POST /api/v1/auth/register \
  "$(jq -nc --arg e "$EMAIL" --arg p "$PASSWORD" \
     '{email:$e, password:$p, firstName:"Smoke", lastName:"Test", dob:"1985-04-12", zip:"55374"}')"
expect_status "register new member" 201

request POST /api/v1/auth/login "$(jq -nc --arg e "$EMAIL" --arg p "$PASSWORD" '{email:$e, password:$p}')"
expect_status "login" 200
TOKEN="$(jq -r '.accessToken // empty' "$RESP_FILE")"
[[ -n "$TOKEN" ]] || fail "login returned no accessToken"

request GET /api/v1/members/me/id-card "" "$TOKEN"
expect_status "member ID card" 200
jq -e 'type == "object"' "$RESP_FILE" >/dev/null || fail "member ID card is not a JSON object"

request GET "/api/v1/providers?type=dentist&zip=$ZIP&radius=10"
expect_status "dentist search near $ZIP" 200
jq -e '.total > 0' "$RESP_FILE" >/dev/null || fail "dentist search near $ZIP returned no providers"

request GET /api/v1/wellness/programs "" "$TOKEN"
expect_status "wellness programs" 200
PROGRAM_ID="$(jq -r --arg n "$PROGRAM_NAME" '.[] | select(.name == $n) | .programId' "$RESP_FILE" | head -n 1)"
[[ -n "$PROGRAM_ID" ]] || fail "wellness program \"$PROGRAM_NAME\" not found"

request POST "/api/v1/wellness/programs/$PROGRAM_ID/enroll" "" "$TOKEN"
expect_status "enroll in \"$PROGRAM_NAME\"" 201

CHAT_STATUS="$(curl -sS -N --max-time 60 -o "$SSE_FILE" -w '%{http_code}' \
  -X POST "$BASE_URL/api/v1/chat" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: text/event-stream' \
  --data '{"message":"Find a dentist near 55374"}')" || CHAT_STATUS="000"
[[ "$CHAT_STATUS" == "200" ]] || fail "chat stream (HTTP $CHAT_STATUS)"
grep -q '^event: session' "$SSE_FILE" || fail "chat stream has no session event"
grep -q '^event: done' "$SSE_FILE" || fail "chat stream has no done event"
grep -q '^event: error' "$SSE_FILE" && fail "chat stream emitted an error event"
pass "chat stream (session and done events)"

echo "All smoke checks passed against $BASE_URL"
