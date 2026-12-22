#!/usr/bin/env bash
# Scan one container image for critical and high CVEs that have a fix.
#
#   scripts/ci/trivy-scan.sh [--local] [--report-only] [--sarif <file>] <image>
#
# --local        the image is in the local Docker engine (default: pull it from its registry)
# --report-only  exit 0 even when there are findings (images we do not build)
# --sarif <file> also write the findings for GitHub code scanning
#
# CVEs without a fix are left out: nobody can act on them, and they would keep every scan red.
set -euo pipefail

# Pinned by digest, because Trivy's tags were hijacked in March 2026. The container gets neither the Docker socket nor
# any token: a local image reaches it as a file.
TRIVY_IMAGE='ghcr.io/aquasecurity/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36'

local_image=false report_only=false sarif=''
while [[ $# -gt 1 ]]; do
  case "$1" in
    --local) local_image=true ;;
    --report-only) report_only=true ;;
    --sarif) sarif="$2"; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
image="${1:?usage: trivy-scan.sh [--local] [--report-only] [--sarif <file>] <image>}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Reports come back on stdout, so the container writes no files into the mounted folder. The volume keeps the
# vulnerability databases between scans.
trivy() {
  docker run --rm -v "$work:/work:ro" -v attraccess-trivy-cache:/cache "$TRIVY_IMAGE" --cache-dir /cache --quiet "$@"
}

target=(--image-src remote "$image")
if [[ "$local_image" == true ]]; then
  docker save "$image" -o "$work/image.tar"
  target=(--input /work/image.tar)
fi
trivy image --scanners vuln --severity CRITICAL,HIGH --ignore-unfixed --timeout 20m \
  --format json "${target[@]}" >"$work/report.json"
if [[ -n "$sarif" ]]; then
  trivy convert --format sarif /work/report.json >"$sarif"
fi

rows="$(jq -r '[.Results[]? | .Target as $target | .Vulnerabilities[]?
  | [.Severity, .VulnerabilityID, .PkgName, .InstalledVersion, .FixedVersion, (.PkgPath // $target)]]
  | unique | .[] | @tsv' "$work/report.json")"
count="$(grep -c . <<<"$rows" || true)"

echo "$image: $count critical or high findings with a fix"
[[ "$count" == 0 ]] || column -t -s $'\t' <<<"$rows"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo "### \`$image\`: $count critical or high findings with a fix"
    if [[ "$count" != 0 ]]; then
      printf '\n| Severity | CVE | Package | Installed | Fixed in | Where |\n| --- | --- | --- | --- | --- | --- |\n'
      # A step summary holds 1 MiB; the log has every row.
      head -n 200 <<<"$rows" | awk -F'\t' '{ printf "| %s | %s | %s | %s | %s | %s |\n", $1, $2, $3, $4, $5, $6 }'
    fi
    echo
  } >>"$GITHUB_STEP_SUMMARY"
fi

[[ "$count" == 0 || "$report_only" == true ]]
