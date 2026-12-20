#!/usr/bin/env bash
# Waits until this run's image jobs that a HIL job flashes have finished, and fails when one of them did not succeed.
#
#   IMAGES='{touch-v2-plain,emulator}' wait-for-images.sh
#
# The HIL jobs start alongside the image builds instead of after them: their setup (PostgreSQL, ESP-IDF, the labgrid
# client, Tailscale) takes about as long as a build. A job waits here, before it asks for a reader, so a failed build
# never holds one. Reads the run's jobs with gh (GH_TOKEN with actions: read); the image jobs are named
# "images (<name>)", with the calling job's name in front when another workflow calls this one.
# HIL_IMAGES_WAIT_SECONDS (default 2400) bounds the wait, HIL_IMAGES_POLL_SECONDS (default 15) the polling.
set -euo pipefail

: "${IMAGES:?IMAGES lists the image jobs, e.g. {touch-plain,emulator}}"
: "${GITHUB_REPOSITORY:?}" "${GITHUB_RUN_ID:?}"
wait_seconds="${HIL_IMAGES_WAIT_SECONDS:-2400}"
poll_seconds="${HIL_IMAGES_POLL_SECONDS:-15}"
IFS=, read -r -a wanted <<<"${IMAGES//[\{\}]/}"
deadline=$((SECONDS + wait_seconds))

while :; do
  # filter=latest: a re-run of the failed jobs keeps the image jobs of the earlier attempt.
  jobs="$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?filter=latest&per_page=100" \
    --jq '.jobs[] | [.name, .status, (.conclusion // "")] | @tsv')"
  pending=()
  for image in "${wanted[@]}"; do
    line="$(awk -F'\t' -v suffix="images ($image)" \
      'length($1) >= length(suffix) && substr($1, length($1) - length(suffix) + 1) == suffix' <<<"$jobs" | head -n1)"
    if [[ -z "$line" ]]; then
      pending+=("$image (not started)")
      continue
    fi
    IFS=$'\t' read -r _ status conclusion <<<"$line"
    if [[ "$status" != completed ]]; then
      pending+=("$image ($status)")
    elif [[ "$conclusion" != success ]]; then
      echo "::error::The $image image job ended with $conclusion: nothing to flash"
      exit 1
    fi
  done
  if ((${#pending[@]} == 0)); then
    echo "Images ready: ${wanted[*]}"
    exit 0
  fi
  if ((SECONDS >= deadline)); then
    echo "::error::Still waiting for images after ${wait_seconds}s: ${pending[*]}"
    exit 1
  fi
  echo "Waiting for ${pending[*]}"
  sleep "$poll_seconds"
done
