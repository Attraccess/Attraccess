#!/bin/sh
# Runs the setup, then stays as an almost idle process: a container that ended would not run again after a reboot.
trap 'kill "$child" 2>/dev/null; exit 0' TERM INT

node /app/docker/setup/setup.mjs &
child=$!
if ! wait "$child"; then
  # The message is in the log above. Wait before the restart policy starts the next attempt.
  sleep 20 &
  child=$!
  wait "$child"
  exit 1
fi

sleep infinity &
child=$!
wait "$child"
