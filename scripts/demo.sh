#!/usr/bin/env bash
# Runs three scenarios against the local API. Start `npm run inngest` and
# `npm run app` first, and watch the runs at http://localhost:8288
set -euo pipefail
API=${API:-http://localhost:3000}

post() { curl -s -X POST "$API$1" -H 'content-type: application/json' -d "${2:-{\}}"; echo; }
status() { curl -s "$API/orders/$1" | sed -E 's/.*"status":"([^"]+)".*/\1/'; }
wait_for() { # order, status, max seconds
  for _ in $(seq 1 "$3"); do [ "$(status "$1")" = "$2" ] && return 0; sleep 1; done
  echo "!! $1 did not reach '$2' (now: $(status "$1"))"; return 1
}
place() { post /orders "$1" | sed -E 's/.*"orderId":"([^"]+)".*/\1/'; }
timeline() { curl -s "$API/orders/$1" | tr '{' '\n' | sed -nE 's/.*"at":"([^"]+)","note":"([^"]+)".*/  \1  \2/p'; }

# Make sure the dev server knows the app's functions before sending events.
curl -s -X PUT "$API/api/inngest" >/dev/null

echo "== Scenario 1: first driver ignores the offer, second accepts, ERP fails once =="
A=$(place '{"customerId":"cust-acme","litres":1000,"site":"Gurugram depot"}')
echo "placed $A; first driver is not accepting (15s timeout)..."
wait_for "$A" awaiting_driver 10
FIRST=$(curl -s "$API/orders/$A" | sed -E 's/.*"driverId":"([^"]+)".*/\1/')
for _ in $(seq 1 40); do
  NOW=$(curl -s "$API/orders/$A" | sed -E 's/.*"driverId":"([^"]+)".*/\1/')
  [ "$NOW" != "$FIRST" ] && break; sleep 1
done
echo "reassigned from $FIRST to $NOW; second driver accepts"
post "/orders/$A/accept" >/dev/null
wait_for "$A" out_for_delivery 15
post "/orders/$A/deliver" '{"dispensedLitres":1000}' >/dev/null
wait_for "$A" invoiced 40
timeline "$A"

echo
echo "== Scenario 2: order over the credit limit =="
B=$(place '{"customerId":"cust-blocked","litres":500}')
wait_for "$B" credit_rejected 15
timeline "$B"

echo
echo "== Scenario 3: meter reports 900 L of 1000 L ordered (variance alert) =="
C=$(place '{"customerId":"cust-metro","litres":1000,"site":"Manesar plant"}')
wait_for "$C" awaiting_driver 10
post "/orders/$C/accept" >/dev/null
wait_for "$C" out_for_delivery 15
post "/orders/$C/deliver" '{"dispensedLitres":900}' >/dev/null
wait_for "$C" invoiced 40
timeline "$C"

echo
echo "== Final state =="
curl -s "$API/orders"; echo
