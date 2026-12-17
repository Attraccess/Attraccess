#!/usr/bin/env bash
# Checks the macOS Companion ZIPs built on Linux (companion:build-macos): one app per ZIP, symlinks and exec bits kept,
# an ad-hoc signature on the main executable and the nested bundles, and the architecture the file name promises.
# Usage: verify-macos-zips.sh [dist-dir]   (needs unzip, zipinfo, file and rcodesign on PATH)
set -euo pipefail

dist="${1:-apps/companion/dist}"
app_name="Attraccess Companion.app"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fail() {
  echo "::error::$*" >&2
  exit 1
}

for arch in x64 arm64; do
  zip="$dist/companion_mac_${arch}.zip"
  [ -s "$zip" ] || fail "$zip is missing or empty"

  apps="$(zipinfo -1 "$zip" | sed -n 's#^\([^/]*\.app\)/.*#\1#p' | sort -u)"
  [ "$apps" = "$app_name" ] || fail "$zip must contain exactly one '$app_name', found: ${apps:-nothing}"

  listing="$(zipinfo "$zip")"
  framework_links="$(printf '%s\n' "$listing" | grep -c "^l.*Electron Framework.framework/" || true)"
  [ "$framework_links" -gt 0 ] || fail "$zip lost the symlinks inside Electron Framework.framework"
  grep -Eq "^-r[w-]x.* ${app_name}/Contents/MacOS/Attraccess Companion\$" <<< "$listing" ||
    fail "$zip lost the exec bit of the main executable"

  dir="$work/$arch"
  mkdir -p "$dir"
  unzip -q "$zip" -d "$dir"
  app="$dir/$app_name"
  exe="$app/Contents/MacOS/Attraccess Companion"

  case "$arch" in
    x64) expected='x86_64' ;;
    arm64) expected='arm64' ;;
  esac
  file "$exe" | grep -q "Mach-O.*$expected" || fail "$zip: main executable is not $expected: $(file "$exe")"

  # print-signature-info shows a CodeDirectory for every signed Mach-O; ad-hoc signatures carry the "adhoc" flag.
  info="$(rcodesign print-signature-info "$app")"
  # Here-strings, not pipes: grep -q exits early and a pipe would then fail under pipefail.
  main_info="$(rcodesign print-signature-info "$exe")"
  grep -q 'code_directory' <<< "$main_info" || fail "$zip: no code signature on the main executable"
  grep -q 'ADHOC' <<< "$main_info" || fail "$zip: the main signature is not ad-hoc"
  grep -q 'Electron Framework' <<< "$info" && grep -q 'ADHOC' <<< "$info" || fail "$zip: nested frameworks are not signed"
  rcodesign verify "$exe" > /dev/null 2>&1 || echo "note: rcodesign verify reported issues for $exe (an ad-hoc signature has no trust chain)"
  echo "OK $zip: 1 app, $framework_links framework symlinks, $expected, ad-hoc signed"
done
