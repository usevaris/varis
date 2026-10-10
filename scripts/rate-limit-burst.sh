#!/bin/sh
# Bursts each rate-limited endpoint one request past its limit and checks the
# last answer is the limit's, and the first is not. Limits are in
# lib/rate-limit.ts; keep the counts here in step with them.
#
#   AGENT_KEY=var_ak_... scripts/rate-limit-burst.sh [base_url]
#
# base_url defaults to http://localhost:3000. Run it against the local app,
# never production: it uses up the caller's limits for up to 10 minutes.
# Invocations name a service that doesn't exist, so nothing is charged; the
# limit counts them because it runs before the service lookup.

set -eu

BASE="${1:-http://localhost:3000}"
: "${AGENT_KEY:?Set AGENT_KEY to a local agent key}"
FAILED=0

# burst <name> <count> <expect> <curl args...>: sends count requests in
# parallel, then one more, and checks that last one's answer contains expect.
burst() {
  name=$1 count=$2 expect=$3
  shift 3
  first=$(curl -s -o /dev/null -w '%{http_code}' "$@")
  seq 2 "$count" | xargs -P 10 -I{} curl -s -o /dev/null "$@"
  last=$(curl -s -i "$@")
  if echo "$last" | grep -q "$expect" && [ "$first" != 429 ]; then
    echo "ok    $name: request 1 got $first, request $((count + 1)) limited"
  else
    echo "FAIL  $name: request 1 got $first, request $((count + 1)) was not limited"
    FAILED=1
  fi
}

burst "POST /v1/cli/device/code (10 per 10 min per IP)" 10 "HTTP/1.1 429" \
  -X POST "$BASE/api/v1/cli/device/code" \
  -H 'Content-Type: application/json' -d '{"device_name":"burst-test"}'

burst "POST /v1/cli/device/token (60 per min per IP)" 60 "HTTP/1.1 429" \
  -X POST "$BASE/api/v1/cli/device/token" \
  -H 'Content-Type: application/json' -d '{"device_code":"var_dc_burst"}'

burst "POST /v1/invoke (120 per min per agent)" 120 "HTTP/1.1 429" \
  -X POST "$BASE/api/v1/invoke" \
  -H "Authorization: Bearer $AGENT_KEY" -H 'Idempotency-Key: burst' \
  -H 'Content-Type: application/json' -d '{"service_id":"var_srvc_burst"}'

burst "POST /v1/mcp (300 per min per agent)" 300 "HTTP/1.1 429" \
  -X POST "$BASE/api/v1/mcp" \
  -H "Authorization: Bearer $AGENT_KEY" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'

# A page can't answer 429, so the limit shows as a notice.
burst "GET /fund/<token> (60 per min per IP)" 60 "Too many requests" \
  "$BASE/fund/burst-test-token"

exit $FAILED
