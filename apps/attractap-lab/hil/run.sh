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
# Builds the firmware images with build-images.sh (unless READER_IMAGE / EMULATOR_IMAGE
# are set, or HIL_IMAGES names a directory build-images.sh filled, as CI's image jobs do;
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
# HIL_SHARD=<index>/<count> runs one shard of the suite (CI: one per lab reader; placement in shards.py).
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
    [[ -z "${READER_SECURE_BUILD:-}" ]] || export READER_SECURE_BUILD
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
  command -v idf.py >/dev/null || { echo "Source ESP-IDF export.sh first (or set READER_IMAGE/EMULATOR_IMAGE, or HIL_IMAGES)" >&2; exit 1; }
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
READER_BASE_VERSION="${READER_BASE_VERSION:-$(head -n1 "$ROOT/apps/attractap/firmware/version.txt" 2>/dev/null || true)}"
READER_OTA_VERSION="${READER_OTA_VERSION:-$READER_BASE_VERSION-hilota}"
export READER_PROFILE READER_VARIANT="$VARIANT" LAB_CA READER_BASE_VERSION READER_OTA_VERSION

# The images: from HIL_IMAGES (build-images.sh output, e.g. CI's image jobs), else built here into the same layout.
# A plain reader image from build-images.sh refuses every burn (stop-before-burn); a supplied READER_IMAGE is not
# known to, so it gets no conversion tests.
IMAGES="${HIL_IMAGES:-}"
own_reader=
if [[ -n "$IMAGES" ]]; then
  IMAGES="$(cd "$IMAGES" && pwd)"
  [[ -z "${READER_IMAGE:-}" ]] || fail "set READER_IMAGE or HIL_IMAGES, not both"
  own_reader=1
elif [[ "$READER_PROFILE" == secure-lab || -z "${READER_IMAGE:-}" ]]; then
  require_idf
  IMAGES="$WORK/images"
  # Through bash, not its #!/usr/bin/env line: the Nix sandbox of the package's tests has no /usr/bin/env.
  bash "$HERE/build-images.sh" reader "$IMAGES"
  own_reader=1
  if [[ "$READER_PROFILE" == plain && -n "$READER_SECURE_CONVERSION" && "${NO_CONVERSION_BUILD:-}" != 1 ]]; then
    bash "$HERE/build-images.sh" conversion "$IMAGES"
  fi
fi
if [[ -n "$own_reader" ]]; then
  if [[ "$READER_PROFILE" == secure-lab ]]; then READER_IMAGE="$IMAGES/reader.hex"; else READER_IMAGE="$IMAGES/reader.bin"; fi
  [[ -f "$READER_IMAGE" ]] || fail "$IMAGES has no reader image for the $READER_PROFILE profile"
  [[ ! -f "$IMAGES/reader.elf" ]] || READER_ELF="${READER_ELF:-$IMAGES/reader.elf}"
  [[ ! -f "$IMAGES/ota-app.bin" || "${NO_OTA_BUILD:-}" == 1 ]] || READER_OTA_IMAGE="$IMAGES/ota-app.bin"
fi
# "Secure this reader" on the plain place (test_secure_conversion.py, ATT-1208): the API signs the packaged release
# secure image with the run's own keys and the stop-before-burn reader streams it. Never on the secure-lab place.
SECURE_IMAGE_DIR=
SECURE_IMAGE_MANIFEST=
# Set below only for this run's own stop-before-burn reader, never inherited from the caller's shell.
unset ATTRACTAP_CONVERSION_LAB_STOP_BEFORE_BURN
if [[ "$READER_PROFILE" == plain && -n "$READER_SECURE_CONVERSION" && -n "$own_reader" &&
      "${NO_CONVERSION_BUILD:-}" != 1 && -f "$IMAGES/secure-image.json" ]]; then
  SECURE_IMAGE_DIR="$IMAGES/secure-images"
  SECURE_IMAGE_MANIFEST="$IMAGES/secure-image.json"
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
  EMULATOR_IMAGE="${IMAGES:+$IMAGES/emulator.bin}"
  [[ -n "$EMULATOR_IMAGE" && -f "$EMULATOR_IMAGE" ]] || { require_idf; bash "$HERE/build-images.sh" emulator "$WORK/images"
    EMULATOR_IMAGE="$WORK/images/emulator.bin"; }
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
serve_args=()
if [[ "${HIL_RESERVATIONS:-}" == 1 ]]; then
  # Reservations plugin tests (test_z_reservations.py, opt-in): the plugin as built from this checkout, and a TEST
  # license with its module (pnpm serve --license; the lab API is a development build), so it loads on first boot.
  serve_args+=(--license=reservations)
  (cd "$ROOT" && pnpm nx run plugin-reservations:build >"$WORK/reservations-build.log" 2>&1 &&
    node apps/plugins/scripts/install-dev-plugin.mjs --src apps/plugins/reservations/package \
      >>"$WORK/reservations-build.log" 2>&1) || fail "Cannot build the reservations plugin: see $WORK/reservations-build.log"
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
  exec pnpm serve --only=api ${serve_args[@]+"${serve_args[@]}"} >"$WORK/api.log" 2>&1) &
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
  HIL_SHARD="${HIL_SHARD:-}" HIL_WSS="${HIL_WSS:-}" API_TLS_PORT="$API_TLS_PORT" HIL_WSS_TLS_MAX="${HIL_WSS_TLS_MAX:-}" \
  HIL_BLE="${HIL_BLE:-}" HIL_BLE_LONG="${HIL_BLE_LONG:-}" BLE_PERIPHERAL_ADDRESS="${BLE_PERIPHERAL_ADDRESS:-}" \
  SOLO_ADDRESS="${SOLO_ADDRESS:-}" SOLO_USER_CODE="${SOLO_USER_CODE:-}" \
  HIL_BT_SETUP="${HIL_BT_SETUP:-}" BT_CENTRAL_PYTHON="${BT_CENTRAL_PYTHON:-}" HIL_RESERVATIONS="${HIL_RESERVATIONS:-}" \
  labgrid-client -x "$COORDINATOR" -p "$PLACE" session \
    --purpose "${HIL_PURPOSE:-Attractap HIL: NFC emulator tests}" --wait-timeout "${HIL_WAIT_TIMEOUT:-1800}" -- \
    bash "$HERE/run.sh" --in-session "$@"
