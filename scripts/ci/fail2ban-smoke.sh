#!/usr/bin/env bash
# Smoke test for the Attraccess fail2ban jail. Runs the upstream fail2ban
# image against a synthetic log file containing N failed-login lines that match
# the slice-D audit format, plus N failed verification-email resends from a
# second IP and N server failures from a third, then asserts via
# `fail2ban-client status attraccess-auth` that the first two IPs are banned and
# the third is not. A fourth IP only appears inside a logged value and must not be
# banned either.
#
# Designed to run on CI (GitHub Actions, ubuntu-latest). The jail action is
# overridden to `dummy` so the ban is registered in fail2ban's state without
# touching the host firewall, but the upstream image's entrypoint still
# initialises iptables before exec-ing fail2ban-server, so the container is
# granted NET_ADMIN/NET_RAW just like in production compose.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="crazymax/fail2ban:1.1.0"
CONTAINER="attraccess-fail2ban-smoke"
TEST_IP="10.99.0.42"
RESEND_IP="10.99.0.43"
OUTAGE_IP="10.99.0.44"
QUOTED_IP="10.99.0.45"
MAXRETRY=5
FAILURES=6
TIMEOUT_S=60

WORK="$(mktemp -d)"
trap 'docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

mkdir -p "$WORK/jail.d" "$WORK/filter.d" "$WORK/logs"
cp "$REPO_ROOT/fail2ban/jail.d/attraccess.conf" "$WORK/jail.d/attraccess.conf"
cp "$REPO_ROOT/fail2ban/filter.d/attraccess-auth.conf" "$WORK/filter.d/attraccess-auth.conf"

# Point jail at our synthetic log and swap the banaction for dummy so the
# assertion does not depend on host iptables state surviving the run.
sed -i.bak \
  -e "s|/var/lib/docker/containers/\*/\*-json.log|/srv/logs/api.log|" \
  -e "s|action   = %(action_)s|action   = dummy[name=attraccess-auth]|" \
  "$WORK/jail.d/attraccess.conf"
rm "$WORK/jail.d/attraccess.conf.bak"

LOG="$WORK/logs/api.log"
TS="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"
for i in $(seq 1 "$FAILURES"); do
  # Written before the other two, so it has been read by the time they are banned.
  printf 'auth.failed type=login outcome=dependency_failure ip=%s user_id=- username=alice ts=%s reason=Error\n' \
    "$OUTAGE_IP" "$TS" >> "$LOG"
  # A value that looks like a log line of its own, separated by a character only some tools treat as white space.
  printf 'auth.failed type=login outcome=dependency_failure ip=%s user_id=- username=auth.failed\302\205type=login\302\205outcome=x\302\205ip=%s\302\205 ts=%s reason=Error\n' \
    "$OUTAGE_IP" "$QUOTED_IP" "$TS" >> "$LOG"
  printf 'auth.failed type=login outcome=invalid_credentials ip=%s user_id=- username=mallory ts=%s reason=bad_password\n' \
    "$TEST_IP" "$TS" >> "$LOG"
  printf 'auth.failed type=verification_email_resend outcome=invalid_input ip=%s user_id=- username=- ts=%s reason=BadRequestException\n' \
    "$RESEND_IP" "$TS" >> "$LOG"
done

echo "smoke: prepared ${FAILURES} failed-login lines for ${TEST_IP} and ${FAILURES} failed-resend lines for ${RESEND_IP}"

docker run -d --name "$CONTAINER" \
  --cap-add NET_ADMIN \
  --cap-add NET_RAW \
  -e F2B_ATTRACCESS_MAXRETRY="$MAXRETRY" \
  -e F2B_ATTRACCESS_FINDTIME=900 \
  -e F2B_ATTRACCESS_BANTIME=900 \
  -e F2B_LOG_LEVEL=DEBUG \
  -v "$WORK/jail.d:/etc/attraccess/jail.d:ro" \
  -v "$WORK/filter.d:/etc/attraccess/filter.d:ro" \
  -v "$WORK/logs:/srv/logs:ro" \
  -v "$REPO_ROOT/fail2ban/entrypoint.sh:/usr/local/bin/attraccess-fail2ban-entrypoint.sh:ro" \
  --entrypoint /usr/local/bin/attraccess-fail2ban-entrypoint.sh \
  "$IMAGE" >/dev/null

echo "smoke: container started, polling for bans (timeout ${TIMEOUT_S}s)"

deadline=$(( $(date +%s) + TIMEOUT_S ))
while [[ $(date +%s) -lt $deadline ]]; do
  status="$(docker exec "$CONTAINER" fail2ban-client status attraccess-auth 2>/dev/null || true)"
  if grep -qF "$TEST_IP" <<<"$status" && grep -qF "$RESEND_IP" <<<"$status"; then
    if grep -qF "$OUTAGE_IP" <<<"$status"; then
      echo "smoke: FAIL — ${OUTAGE_IP} is banned although only the server failed" >&2
      exit 1
    fi
    if grep -qF "$QUOTED_IP" <<<"$status"; then
      echo "smoke: FAIL — ${QUOTED_IP} is banned although it only appears inside a logged value" >&2
      exit 1
    fi
    echo "smoke: PASS — ${TEST_IP} and ${RESEND_IP} are banned, ${OUTAGE_IP} and ${QUOTED_IP} are not"
    docker exec "$CONTAINER" fail2ban-client status attraccess-auth
    exit 0
  fi
  sleep 1
done

echo "smoke: FAIL — ${TEST_IP} and ${RESEND_IP} were not both banned within ${TIMEOUT_S}s" >&2
echo "--- container state ---" >&2
docker ps -a --filter "name=$CONTAINER" >&2 || true
docker inspect --format '{{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}' \
  "$CONTAINER" >&2 || true
echo "--- fail2ban-client status ---" >&2
docker exec "$CONTAINER" fail2ban-client status attraccess-auth >&2 || true
echo "--- container logs ---" >&2
docker logs "$CONTAINER" >&2 || true
exit 1
