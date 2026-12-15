#!/usr/bin/env bash
# Gives back what a cut-short HIL job (cancelled, timed out) left on the lab coordinator: its place and its
# reservation. LG_PLACE_NAME names the job's own place. The matrix jobs of a workflow run on one lab host at the
# same time, so only the place of this job and the reservations that filter for it are touched: another
# job's live reservation (a different place) is never cancelled. A session's user name is random, so leftovers
# are recognised by the runner's host name (GITHUB_RUNNER_HOST overrides `hostname`).
set -euo pipefail

: "${LG_PLACE_NAME:?set LG_PLACE_NAME to the place of this job}"
host="${GITHUB_RUNNER_HOST:-$(hostname)}"

holder=$(labgrid-client -p "$LG_PLACE_NAME" show | sed -n 's/^ *acquired: *//p')
case "$holder" in
  "$host"/*)
    echo "Releasing $LG_PLACE_NAME, still held by this runner ($holder)"
    labgrid-client -p "$LG_PLACE_NAME" release --kick
    ;;
esac

# `reservations` prints one block per reservation: "Reservation 'TOKEN':", "  owner: user/host", and under
# "  filters:" one "    <name>: name=<place> ..." line per filter. A reservation counts only when its owner
# is this runner and a filter names exactly this job's place.
labgrid-client reservations | awk -v host="$host/" -v place="$LG_PLACE_NAME" '
  function flush() { if (token != "" && mine && wanted) print token }
  /^Reservation / { flush(); token = $2; gsub(/[\047:]/, "", token); mine = 0; wanted = 0; next }
  /^ *owner: / { mine = (index($2, host) == 1); next }
  /^ *[^ :]+: / {
    for (i = 2; i <= NF; i++) if ($i == "name=" place) wanted = 1
  }
  END { flush() }' |
  while read -r token; do
    echo "Cancelling reservation $token of this job"
    labgrid-client cancel-reservation "$token"
  done
