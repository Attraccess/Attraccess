#!/usr/bin/env bash
# Hardware-in-the-loop tests: real reader firmware against the NFC card emulator.
#
#   pnpm nx run attractap-lab:hil [-- PYTEST_ARGS]
#
# Off the readers' LAN (CI), set API_RELAY_SSH (e.g. labgrid@lab-host),
# API_RELAY_HOST (lab host address on the readers' LAN) and API_RELAY_PORT
# (one of the lab host's relay ports, NixOS option readerApiRelay.ports): an SSH
# reverse tunnel on the lab host then carries the readers' API traffic. Runs on
# different places in parallel need different ports.
#
# Builds both firmware images (unless READER_IMAGE / EMULATOR_IMAGE are set;
# the reader image for READER_VARIANT, by default the place name without its
# -<n> suffix), starts an API with a throwaway PostgreSQL database (waiting up to
# API_START_TIMEOUT seconds, default 600), and runs pytest inside one labgrid
# session on LG_PLACE_NAME. Needs ESP-IDF (source export.sh) for the builds,
# the labgrid client environment (LAB_PYTHON: labgrid fork + pytest) and a lab
# host with readerWifi enabled. Artifacts land in apps/attractap-lab/hil-artifacts.
#
# The API runs with the real-cards/wiretap.cjs preload (NODE_OPTIONS); WIRETAP_FILE
# (hil-artifacts/wiretap.jsonl, started fresh per run) holds the plaintext reader conversation
# the wire fixture reads. It records card APDUs in full: lab evidence only, never commit it.
# The same way fake-sumup.cjs answers every request to SumUp: no lab run can start a real payment.
#
# READER_PROFILE=secure-lab runs on the Secure Boot lab reader (default place
# attractap-touch-v2-secure-1; README "Secure lab reader"): the reader image is
# built with -DATTRACTAP_SECURE_PROFILE=ON -DATTRACTAP_SECURE_LAB=ON, signed with
# the lab key into Intel HEX, and written encrypted. READER_SECURE_BUILD=<dir>
# reuses a lab secure build directory. The place's `profile` tag must match.
#
# Update-over-Wi-Fi tests (test_ota.py): after the reader build, the same build
# directory is built again with -DATTRACTAP_VERSION_OVERRIDE=<version>-hilota and its
# app image is what the API offers; the API runs with
# ATTRACTAP_FIRMWARE_ASSETS_DIR pointing at a scratch directory the tests write to.
# With a prebuilt READER_IMAGE the tests skip unless READER_OTA_IMAGE (an app image),
# READER_OTA_VERSION and READER_BASE_VERSION are set too. NO_OTA_BUILD=1 skips the
# second build (the OTA tests then skip).
#
# Crash report tests (test_crash_upload.py): plain reader images are built with the
# lab-only crash trigger (-DATTRACTAP_CRASH_TRIGGER=ON), and the reader's ELF
# (READER_ELF, set by the builds here) is published to the API as a symbol-only
# firmware entry so the uploaded coredump can be symbolicated. API_LOG points the
# tests at the API's log.
#
# HIL_WSS=1: the reader connects over wss:// with certificate validation, like a production
# reader on an HTTPS server. Reader images are built with -DATTRACTAP_LAB_CA=<lab CA> (created on
# first use into apps/attractap-lab/lab-tls, gitignored; src/attractap_lab/lab_tls.py), a prebuilt
# READER_IMAGE or READER_SECURE_BUILD must embed that CA, and the tests start a TLS front on
# API_TLS_PORT (a free port by default) that forwards to the API; the relay carries that port.
# HIL_WSS_TLS_MAX=1.2 pins the front to TLS 1.2 (default: 1.2 and 1.3).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Second stage, run by labgrid-client inside the session: holding the place
# also serializes runs that relay through the same lab host port.
if [[ "${1:-}" == --in-session ]]; then
  shift
  relay_pid=
  if [[ -n "${API_RELAY_SSH:-}" ]]; then
    ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 \
      -R "0.0.0.0:$READER_API_PORT:127.0.0.1:${API_TLS_PORT:-$API_PORT}" "$API_RELAY_SSH" &
    relay_pid=$!
    sleep 3
    kill -0 "$relay_pid" 2>/dev/null || { echo "API relay through $API_RELAY_SSH failed" >&2; exit 1; }
  fi
  status=0
  "$LAB_PYTHON" -m pytest "$HERE" -p no:cacheprovider -v "$@" || status=$?
  [[ -z "$relay_pid" ]] || kill "$relay_pid" 2>/dev/null || true
  exit "$status"
fi

ROOT="$(cd "$HERE/../../.." && pwd)"
fail() { echo "$*" >&2; exit 1; }
READER_PROFILE="${READER_PROFILE:-plain}"
case "$READER_PROFILE" in
  plain)
    PLACE="${LG_PLACE_NAME:-attractap-touch-v2-1}"
    # Places are named <firmware variant>-<n>.
    VARIANT="${READER_VARIANT:-${PLACE%-*}}"
    ;;
  secure-lab)
    PLACE="${LG_PLACE_NAME:-attractap-touch-v2-secure-1}"
    VARIANT="${READER_VARIANT:-attractap-touch-v2}"
    [[ -z "${READER_IMAGE:-}" ]] ||
      fail "READER_PROFILE=secure-lab builds its own signed image; set READER_SECURE_BUILD to reuse a lab secure build directory"
    if [[ -n "${READER_SECURE_BUILD:-}" && "$READER_SECURE_BUILD" != /* ]]; then
      READER_SECURE_BUILD="$PWD/$READER_SECURE_BUILD"
    fi
    ;;
  *) fail "READER_PROFILE must be plain or secure-lab" ;;
esac
COORDINATOR="${LG_COORDINATOR:-attractap-lab:20408}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/attractap-hil.XXXXXX")"

# The labgrid client's own interpreter: the pip labgrid lacks our fork's fixes.
if [[ -z "${LAB_PYTHON:-}" ]]; then
  client="$(command -v labgrid-client)"
  target="$(grep -ao '"/[^"]*/bin/labgrid-client"' "$(readlink -f "$client")" | tr -d '"' | head -1 || true)"
  LAB_PYTHON="$(dirname "${target:-$client}")/python3"
fi
"$LAB_PYTHON" -c 'import labgrid, pytest' || {
  echo "LAB_PYTHON=$LAB_PYTHON needs labgrid and pytest" >&2; exit 1; }

# A plain image leaves a Secure Boot reader unbootable, and the secure-lab write
# needs a lab reader: the place's `profile` tag (plain if it has none) must match.
place="$(labgrid-client -x "$COORDINATOR" -p "$PLACE" show)" || fail "Cannot read place $PLACE from $COORDINATOR"
place_profile="$(sed -n 's/^ *tags:.*[ ,]profile=\([a-z-]*\).*/\1/p' <<<"$place" | head -1)"
[[ "${place_profile:-plain}" == "$READER_PROFILE" ]] ||
  fail "$PLACE is a ${place_profile:-plain} reader, but READER_PROFILE=$READER_PROFILE"

# Always passed, so a reused build directory does not keep the CA of an earlier HIL_WSS run.
LAB_CA=
if [[ "${HIL_WSS:-}" == 1 ]]; then
  LAB_CA="$(python3 "$HERE/../src/attractap_lab/lab_tls.py" ca)" || fail "HIL_WSS=1 could not create the lab CA"
fi

require_idf() {
  command -v idf.py >/dev/null || { echo "Source ESP-IDF export.sh first (or set READER_IMAGE/EMULATOR_IMAGE)" >&2; exit 1; }
}

# "Secure this reader" (ATT-1208) exists only for variants with a secure profile build: their plain build runs the
# conversion client (the firmware's CMakeLists.txt reads the same ATTRACTAP_SECURE_PROFILE_BUILD switch). Touch V1
# has none, so its runs build no secure image, keep the API's release-build gate and skip test_secure_conversion.py.
# The grep reads the variant file itself, not what it include()s: enough for the HIL places' variants.
READER_SECURE_CONVERSION=
if grep -Eq '^[[:space:]]*set\(ATTRACTAP_SECURE_PROFILE_BUILD "?true"?\)' \
  "$ROOT/apps/attractap/firmware/variants/$VARIANT.cmake" 2>/dev/null; then
  READER_SECURE_CONVERSION=1
fi

# The second build of the reader's build directory: same sources, another version
# string, so the reader can update from the base image to this one.
READER_BASE_VERSION="${READER_BASE_VERSION:-$(head -n1 "$ROOT/apps/attractap/firmware/version.txt" 2>/dev/null || true)}"
READER_OTA_VERSION="${READER_OTA_VERSION:-$READER_BASE_VERSION-hilota}"
build_ota_image() { # build directory, extra CMake arguments...
  [[ "${NO_OTA_BUILD:-}" != 1 ]] || return 0
  local directory="$1"; shift
  (cd "$ROOT/apps/attractap/firmware" &&
    idf.py -B "$directory" -DSDKCONFIG="$directory/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
      -DATTRACTAP_LOG_LEVEL=DEBUG -DATTRACTAP_TEST_HOOKS=ON -DATTRACTAP_BEEPER_DEFAULT=OFF \
      -DATTRACTAP_VERSION_OVERRIDE="$READER_OTA_VERSION" -DATTRACTAP_LAB_CA="$LAB_CA" "$@" ${READER_CMAKE_ARGS:-} \
      build >"$WORK/ota-build.log")
  cp "$directory/attractap.bin" "$WORK/ota-app.bin"
  READER_OTA_IMAGE="$WORK/ota-app.bin"
}

if [[ "$READER_PROFILE" == secure-lab ]]; then
  require_idf
  firmware="$ROOT/apps/attractap/firmware"
  if [[ -z "${READER_SECURE_BUILD:-}" ]]; then
    READER_SECURE_BUILD="$firmware/build/hil-$VARIANT-secure-lab"
    (cd "$firmware" && python3 tools/build_individual_ca_certs.py >/dev/null &&
      idf.py -B "$READER_SECURE_BUILD" -DSDKCONFIG="$READER_SECURE_BUILD/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
        -DATTRACTAP_LOG_LEVEL=DEBUG -DATTRACTAP_TEST_HOOKS=ON -DATTRACTAP_BEEPER_DEFAULT=OFF \
        -DATTRACTAP_VERSION_OVERRIDE= -DATTRACTAP_LAB_CA="$LAB_CA" \
        -DATTRACTAP_SECURE_PROFILE=ON -DATTRACTAP_SECURE_LAB=ON ${READER_CMAKE_ARGS:-} build >"$WORK/reader-build.log")
    built_here=1
  fi
  # Copy the ELF before the OTA build below rebuilds this directory (another version string, so another
  # ELF and build id): the coredump's build id is the flashed ELF's.
  cp "$READER_SECURE_BUILD/attractap.elf" "$WORK/reader.elf" 2>/dev/null || true
  # Refuses anything but a lab secure build (a release-mode image would switch the reader to release mode for good).
  python3 "$firmware/tools/secure_lab_reader.py" hex --build-dir "$READER_SECURE_BUILD" --output "$WORK/reader.hex" \
    >"$WORK/reader-sign.log"
  READER_IMAGE="$WORK/reader.hex"
  [[ -z "${built_here:-}" ]] || build_ota_image "$READER_SECURE_BUILD" -DATTRACTAP_SECURE_PROFILE=ON -DATTRACTAP_SECURE_LAB=ON
  READER_ELF="${READER_ELF:-$WORK/reader.elf}"
elif [[ -z "${READER_IMAGE:-}" ]]; then
  require_idf
  built_plain_reader=1
  firmware="$ROOT/apps/attractap/firmware"
  build="$firmware/build/hil-$VARIANT"
  # For a variant with a secure profile, a plain lab image runs the "Secure this reader" conversion up to verify and
  # refuses every burn (ATT-1208): -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=ON. Its conversion client needs
  # sdkconfig.conversion, which ESP-IDF applies only to a fresh sdkconfig: an older build directory's sdkconfig is
  # dropped once.
  if [[ -n "$READER_SECURE_CONVERSION" ]]; then
    grep -q '^CONFIG_SPI_FLASH_DANGEROUS_WRITE_ALLOWED=y' "$build/sdkconfig" 2>/dev/null || rm -f "$build/sdkconfig"
  fi
  (cd "$firmware" && python3 tools/build_individual_ca_certs.py >/dev/null &&
    idf.py -B "$build" -DSDKCONFIG="$build/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
      -DATTRACTAP_LOG_LEVEL=DEBUG -DATTRACTAP_TEST_HOOKS=ON -DATTRACTAP_BEEPER_DEFAULT=OFF \
      -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=ON \
      -DATTRACTAP_CRASH_TRIGGER=ON -DATTRACTAP_VERSION_OVERRIDE= -DATTRACTAP_LAB_CA="$LAB_CA" ${READER_CMAKE_ARGS:-} \
      build >"$WORK/reader-build.log")
  (cd "$build" && esptool --chip esp32s3 merge-bin -o "$WORK/reader.bin" @flash_args >/dev/null)
  READER_IMAGE="$WORK/reader.bin"
  # Copy the ELF before the OTA build rebuilds this directory (another version string, so another
  # ELF and build id): the reader runs this build, and its coredumps carry this ELF's build id.
  cp "$build/attractap.elf" "$WORK/reader.elf"
  READER_ELF="${READER_ELF:-$WORK/reader.elf}"
  build_ota_image "$build" -DATTRACTAP_CRASH_TRIGGER=ON -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=ON
fi
# "Secure this reader" on the plain place (test_secure_conversion.py, ATT-1208): the unsigned release secure
# image of the variant, packaged like a release (secure_packaging.py), for the API to sign with the run's own
# keys. The reader only streams it into its inactive slot and staging: its stop-before-burn build refuses the
# burn, so this image never boots. Only for a variant with a secure profile, never on the secure-lab place, and only
# when run.sh built the stop-before-burn reader itself (a supplied READER_IMAGE is not known to refuse burns).
# NO_CONVERSION_BUILD=1 skips it (tests skip).
SECURE_IMAGE_DIR=
SECURE_IMAGE_MANIFEST=
# Set below only for this run's own stop-before-burn reader, never inherited from the caller's shell.
unset ATTRACTAP_CONVERSION_LAB_STOP_BEFORE_BURN
if [[ "$READER_PROFILE" == plain && -n "$READER_SECURE_CONVERSION" && -n "${built_plain_reader:-}" &&
      "${NO_CONVERSION_BUILD:-}" != 1 ]]; then
  require_idf
  secure_build="$ROOT/apps/attractap/firmware/build/hil-secure-$VARIANT"
  (cd "$ROOT/apps/attractap/firmware" &&
    idf.py -B "$secure_build" -DSDKCONFIG="$secure_build/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
      -DATTRACTAP_TEST_HOOKS=OFF -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=OFF -DATTRACTAP_CRASH_TRIGGER=OFF \
      -DATTRACTAP_LAB_CA= -DATTRACTAP_SECURE_PROFILE=ON build >"$WORK/secure-build.log")
  SECURE_IMAGE_DIR="$WORK/secure-images"
  mkdir -p "$SECURE_IMAGE_DIR"
  SECURE_IMAGE_MANIFEST="$WORK/secure-image.json"
  (cd "$ROOT/apps/attractap/firmware" && python3 - "$secure_build" "$SECURE_IMAGE_DIR" "$VARIANT" "$SECURE_IMAGE_MANIFEST" <<'PY'
import json, sys
from secure_packaging import package_secure_images
build, out, variant, manifest = sys.argv[1:]
entry = package_secure_images(build, out, "hil", variant)
if entry is None:
    sys.exit("the secure build lacks the profile marker")
open(manifest, "w").write(json.dumps(entry))
PY
  )
  # The API skips its release-build gate only for readers built with stop-before-burn (secure-conversion.service.ts).
  export ATTRACTAP_CONVERSION_LAB_STOP_BEFORE_BURN=true
fi
if [[ -n "$LAB_CA" ]]; then
  # A reader without the CA would only fail its handshakes; the update image must trust it too, or the
  # reader never comes back after the OTA tests.
  for image in "$READER_IMAGE" ${READER_OTA_IMAGE:+"$READER_OTA_IMAGE"}; do
    python3 "$HERE/../src/attractap_lab/lab_tls.py" check-image "$image" ||
      fail "HIL_WSS=1 needs reader images that trust the lab CA"
  done
fi
if [[ -z "${EMULATOR_IMAGE:-}" ]]; then
  require_idf
  emulator="$ROOT/apps/attractap/nfc-emulator"
  (cd "$emulator" && ./scripts/idf.sh build >"$WORK/emulator-build.log")
  (cd "$emulator/build" && esptool --chip esp32s3 merge-bin -o "$WORK/emulator.bin" @flash_args >/dev/null)
  EMULATOR_IMAGE="$WORK/emulator.bin"
fi

API_PORT="${API_PORT:-$(python3 -c 'import socket; s=socket.socket(); s.bind(("", 0)); print(s.getsockname()[1])')}"
if [[ -n "$LAB_CA" ]]; then
  API_TLS_PORT="${API_TLS_PORT:-$(python3 -c 'import socket; s=socket.socket(); s.bind(("", 0)); print(s.getsockname()[1])')}"
else
  API_TLS_PORT=
fi
export STORAGE_ROOT="$WORK/storage"
# The run's own PostgreSQL database on the server HIL_DATABASE_ADMIN_URL (else DATABASE_URL, else .env) names;
# the API, the seed and the tests reach it through DATABASE_URL. Dropped when the run ends.
# HIL_DATABASE_URL names a database that already exists (used as is, never dropped).
own_database=0
if [[ -n "${HIL_DATABASE_URL:-}" ]]; then
  DATABASE_URL="$HIL_DATABASE_URL"
else
  DATABASE_URL="$(node "$HERE/throwaway-db.mjs" create)" || fail "Cannot create the throwaway database: set HIL_DATABASE_ADMIN_URL"
  own_database=1
fi
export DATABASE_URL
if [[ "${HIL_BLE:-}" == 1 ]]; then
  # Plugin BLE tests (test_ble.py, opt-in): the lab fixture plugin talks to devices through context.ble.
  fixture="$STORAGE_ROOT/plugins/ble-lab-fixture"
  mkdir -p "$fixture"
  (cd "$ROOT" && node apps/plugins/scripts/esbuild-backend.mjs --entry apps/attractap-lab/ble-fixture-plugin/plugin.ts \
    --outfile "$fixture/dist/index.js" >"$WORK/ble-fixture-build.log")
  cp "$ROOT/apps/attractap-lab/ble-fixture-plugin/plugin.json" "$fixture/"
fi
ARTIFACTS="$(cd "$HERE/.." && pwd)/hil-artifacts"
mkdir -p "$ARTIFACTS"
export WIRETAP_FILE="$ARTIFACTS/wiretap.jsonl"
: >"$WIRETAP_FILE"
WIRETAP_PRELOAD="$(cd "$HERE/../real-cards" && pwd)/wiretap.cjs"
# The update tests offer lab images through this directory (see test_ota.py).
export ATTRACTAP_FIRMWARE_ASSETS_DIR="$WORK/firmwares"
mkdir -p "$ATTRACTAP_FIRMWARE_ASSETS_DIR"
if [[ -n "${READER_ELF:-}" && -f "$READER_ELF" ]]; then
  # Symbols only: no reader runs a firmware of this name, so nothing is ever offered for it. The API
  # indexes it at startup by its build id (the ELF's SHA-256, which every coredump of it carries).
  cp "$READER_ELF" "$ATTRACTAP_FIRMWARE_ASSETS_DIR/hil-reader.elf"
  python3 - "$READER_ELF" "$ATTRACTAP_FIRMWARE_ASSETS_DIR/firmwares.json" <<'PY'
import hashlib, json, sys
build_id = hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest()
entry = {"name": "hil-symbols", "friendlyName": "HIL symbols", "variant": "hil-symbols",
         "variantFriendlyName": "HIL symbols", "version": "0.0.0", "boardFamily": "ESP32-S3",
         "filename": "none.bin", "filenameOTA": "none.bin", "elfFilename": "hil-reader.elf",
         "buildId": build_id, "chip": "esp32s3", "flashMode": "dio", "flashFreq": "80m", "flashSize": "16MB"}
json.dump({"firmwares": [entry]}, open(sys.argv[2], "w"))
PY
else
  echo '{"firmwares":[]}' >"$ATTRACTAP_FIRMWARE_ASSETS_DIR/firmwares.json"
fi
# Own process group, so the trap stops pnpm and the API it spawned. NODE_OPTIONS reaches the API
# process through pnpm serve and nx (the preload also loads, harmlessly, into those tools).
set -m
(cd "$ROOT" && PORT="$API_PORT" NODE_OPTIONS="--require $WIRETAP_PRELOAD --require $HERE/fake-sumup.cjs" \
  exec pnpm serve --only=api >"$WORK/api.log" 2>&1) &
api_pid=$!
set +m
cleanup() {
  kill -- "-$api_pid" 2>/dev/null || true
  sleep 1
  if [[ "$own_database" == 1 ]]; then
    node "$HERE/throwaway-db.mjs" drop "$DATABASE_URL" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
api_deadline=$((SECONDS + ${API_START_TIMEOUT:-600}))
until curl -sf -o /dev/null "http://127.0.0.1:$API_PORT/api/info"; do
  kill -0 "$api_pid" 2>/dev/null || { cat "$WORK/api.log" >&2; exit 1; }
  if ((SECONDS > api_deadline)); then
    cat "$WORK/api.log" >&2
    echo "API did not start within ${API_START_TIMEOUT:-600}s (set API_START_TIMEOUT)" >&2
    exit 1
  fi
  sleep 2
done
READER_API_PORT="${API_TLS_PORT:-$API_PORT}"
if [[ -n "${API_RELAY_SSH:-}" ]]; then
  : "${API_RELAY_HOST:?set API_RELAY_HOST to the lab host address on the reader network}"
  API_HOST="$API_RELAY_HOST"
  READER_API_PORT="${API_RELAY_PORT:-20480}"
fi
(cd "$ROOT" && pnpm seed:dev -- --username admin --password password --allow-external-db >"$WORK/seed.log" 2>&1)

cd "$ARTIFACTS"
GRPC_ENABLE_FORK_SUPPORT=0 PYTHONPATH="$HERE/../src:$HERE" LAB_PYTHON="$LAB_PYTHON" \
  READER_OTA_IMAGE="${READER_OTA_IMAGE:-}" READER_BASE_VERSION="$READER_BASE_VERSION" READER_OTA_VERSION="$READER_OTA_VERSION" \
  OTA_ASSETS_DIR="$ATTRACTAP_FIRMWARE_ASSETS_DIR" \
  SECURE_IMAGE_DIR="$SECURE_IMAGE_DIR" SECURE_IMAGE_MANIFEST="$SECURE_IMAGE_MANIFEST" \
  READER_SECURE_CONVERSION="$READER_SECURE_CONVERSION" \
  READER_IMAGE="$READER_IMAGE" READER_VARIANT="$VARIANT" READER_PROFILE="$READER_PROFILE" EMULATOR_IMAGE="$EMULATOR_IMAGE" \
  API_URL="http://127.0.0.1:$API_PORT" DATABASE_URL="$DATABASE_URL" \
  API_HOST="${API_HOST:-}" API_PORT="$API_PORT" READER_API_PORT="$READER_API_PORT" \
  API_RELAY_SSH="${API_RELAY_SSH:-}" WIRETAP_FILE="$WIRETAP_FILE" API_LOG="$WORK/api.log" \
  HIL_WSS="${HIL_WSS:-}" API_TLS_PORT="$API_TLS_PORT" HIL_WSS_TLS_MAX="${HIL_WSS_TLS_MAX:-}" \
  HIL_BLE="${HIL_BLE:-}" HIL_BLE_LONG="${HIL_BLE_LONG:-}" BLE_PERIPHERAL_ADDRESS="${BLE_PERIPHERAL_ADDRESS:-}" \
  SOLO_ADDRESS="${SOLO_ADDRESS:-}" SOLO_USER_CODE="${SOLO_USER_CODE:-}" \
  HIL_BT_SETUP="${HIL_BT_SETUP:-}" BT_CENTRAL_PYTHON="${BT_CENTRAL_PYTHON:-}" \
  labgrid-client -x "$COORDINATOR" -p "$PLACE" session \
    --purpose "${HIL_PURPOSE:-Attractap HIL: NFC emulator tests}" --wait-timeout "${HIL_WAIT_TIMEOUT:-1800}" -- \
    bash "$HERE/run.sh" --in-session "$@"
