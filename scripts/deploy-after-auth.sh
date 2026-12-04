#!/usr/bin/env bash
# Mint a fresh antideploy device code, wait (bounded) for the user to approve
# it, and on success immediately deploy the app and watch the build.
# Prints the activation URL to stdout; never prints the token.
set -u
PROJECT_DIR="/home/z/my-project"
CFG="$HOME/.antideploy/config.json"
MAX_WAIT="${1:-840}"   # seconds to wait for approval

resp=$(curl -sS -m 20 -X POST https://antideploy.com/api/v1/device/code -H 'Content-Type: application/json' -d '{}')
DEVICE_CODE=$(printf '%s' "$resp" | python3 -c "import json,sys;print(json.load(sys.stdin)['deviceCode'])")
# persist the code: the poller can die to a sandbox recycle mid-wait, and a
# fresh poller (or a direct POST /device/token) must be able to resume with
# the SAME deviceCode — the user's approval would otherwise be wasted
printf '%s' "$resp" > "$PROJECT_DIR/tool-results/adi-device-code.json"
chmod 600 "$PROJECT_DIR/tool-results/adi-device-code.json"
printf '%s' "$resp" | python3 -c "
import json, sys
d = json.load(sys.stdin)
print('APPROVE:', d.get('verificationUriComplete') or d.get('verificationUri'))
print('CODE:', d.get('userCode'), '(expires in', d.get('expiresIn', 900)//60, 'min)')"

elapsed=0
while [ "$elapsed" -lt "$MAX_WAIT" ]; do
  sleep 6
  elapsed=$((elapsed + 6))
  code=$(curl -sS --max-time 20 -X POST https://antideploy.com/api/v1/device/token \
    -H 'Content-Type: application/json' \
    -d "{\"deviceCode\":\"$DEVICE_CODE\"}" -w '\n%{http_code}')
  http=$(printf '%s' "$code" | tail -n1)
  body=$(printf '%s' "$code" | sed '$d')
  if [ "$http" = "200" ]; then
    printf '%s' "$body" | python3 -c "
import json, sys, os
d = json.load(sys.stdin)
tok = d.get('token') or d.get('access_token')
if not tok: sys.exit(6)
cfg = os.path.expanduser('~/.antideploy/config.json')
os.makedirs(os.path.dirname(cfg), exist_ok=True)
fd = os.open(cfg, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
os.write(fd, json.dumps({'token': tok}).encode())
os.close(fd)"
    echo "AUTH OK"
    rm -f "$PROJECT_DIR/tool-results/adi-device-code.json"
    break
  fi
done

if [ "$http" != "200" ]; then
  echo "TIMEOUT: not approved within ${MAX_WAIT}s"
  exit 3
fi

echo "==> deploying…"
bash "$PROJECT_DIR/scripts/deploy.sh" 2>&1 | tee "$PROJECT_DIR/tool-results/deploy-run.log"
