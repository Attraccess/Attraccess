#!/usr/bin/env bash
# Checks the macOS Companion ZIPs built on Linux (companion:build-macos): one app per ZIP, symlinks and exec bits kept,
# an ad-hoc signature on the main executable and the nested bundles, the architecture the file name promises, and usb
# with its binary for that architecture.
# Usage: verify-macos-zips.sh [dist-dir]   (needs unzip, zipinfo, file, node and rcodesign on PATH)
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
  # Every file in a Contents/MacOS folder (the app and its helpers) must stay executable.
  macos_files="$(printf '%s\n' "$listing" | grep -E '^-.*/Contents/MacOS/[^/]+$' || true)"
  [ -n "$macos_files" ] || fail "$zip has no Contents/MacOS executables"
  not_exec="$(printf '%s\n' "$macos_files" | grep -Ev '^-..x' || true)"
  [ -z "$not_exec" ] || fail "$zip lost exec bits: $not_exec"
  grep -q "/Contents/MacOS/Attraccess Companion\$" <<< "$macos_files" || fail "$zip has no main executable"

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

  # print-signature-info lists every file of the bundle; each Mach-O file (mach_o:) must carry a code directory with
  # the ADHOC flag. Checked per file, so one unsigned helper or framework binary fails the build.
  # usb and the one binary for this architecture, next to app.asar.
  node "$(dirname "$0")/usb-runtime.cjs" "$app/Contents/Resources" darwin "$arch" || fail "$zip: usb is wrong"

  info="$(rcodesign print-signature-info "$app")"
  report="$(awk '
    function done() { if (path != "" && macho) print (adhoc ? "signed " : "UNSIGNED ") path }
    /^- path: / { done(); path = substr($0, 9); macho = 0; adhoc = 0; next }
    /^ +mach_o:/ { macho = 1 }
    /flags: CodeSignatureFlags\(ADHOC/ { adhoc = 1 }
    END { done() }' <<< "$info")"
  signed="$(grep -c '^signed ' <<< "$report" || true)"
  unsigned="$(grep '^UNSIGNED ' <<< "$report" || true)"
  [ -z "$unsigned" ] || fail "$zip has Mach-O files without an ad-hoc signature: $unsigned"
  for required in 'Contents/MacOS/Attraccess Companion' \
    'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework' \
    "Contents/Resources/node_modules/@node-usb/usb-darwin-$arch/usb.darwin-$arch.node"; do
    grep -qxF "signed $required" <<< "$report" || fail "$zip: no ad-hoc signature on $required"
  done
  echo "OK $zip: 1 app, $framework_links framework symlinks, $expected, $signed Mach-O files ad-hoc signed"
done
