#!/usr/bin/env bash
# Builds the firmware images of a HIL run into one directory, which run.sh reads with HIL_IMAGES=<dir>.
#
#   build-images.sh <part> <out-dir>
#
# Parts (CI builds each in its own job, side by side, and run.sh builds all it needs one after the other):
#   reader      the reader image for READER_PROFILE and READER_VARIANT, its ELF and the update image
#               (reader.bin or reader.hex, reader.elf, ota-app.bin)
#   conversion  plain profile, variants with a secure profile only: the unsigned release secure image the
#               "Secure this reader" tests stream (secure-images/, secure-image.json)
#   emulator    the NFC card emulator (emulator.bin)
#
# Needs ESP-IDF (source export.sh). READER_PROFILE (plain or secure-lab), READER_VARIANT, LAB_CA (the lab CA for
# HIL_WSS, else empty), NO_OTA_BUILD and READER_CMAKE_ARGS mean what they mean for run.sh. READER_SECURE_BUILD
# reuses a lab secure build directory for the secure-lab reader. A plain reader image is built with the lab-only
# crash trigger and, for a variant with a secure profile, stop-before-burn: run.sh relies on both for the images of
# a HIL_IMAGES directory.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
FIRMWARE="$ROOT/apps/attractap/firmware"
fail() { echo "$*" >&2; exit 1; }
# Runs a build with its output in a log of the run; a failed build shows the log's end, where the error is.
logged() { # log file, command...
  local log="$1"; shift
  "$@" >"$log" 2>&1 || { tail -n 80 "$log" >&2; return 1; }
}

PART="${1:-}"
OUT="${2:-}"
[[ -n "$PART" && -n "$OUT" ]] || fail "usage: build-images.sh reader|conversion|emulator <out-dir>"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
READER_PROFILE="${READER_PROFILE:-plain}"
VARIANT="${READER_VARIANT:-attractap-touch-v2}"
LAB_CA="${LAB_CA:-}"
command -v idf.py >/dev/null || fail "Source ESP-IDF export.sh first"

# The second build of the reader's build directory: same sources, another version string, so the reader can update
# from the base image to this one.
READER_BASE_VERSION="${READER_BASE_VERSION:-$(head -n1 "$FIRMWARE/version.txt" 2>/dev/null || true)}"
READER_OTA_VERSION="${READER_OTA_VERSION:-$READER_BASE_VERSION-hilota}"
build_ota_image() { # build directory, extra CMake arguments...
  [[ "${NO_OTA_BUILD:-}" != 1 ]] || return 0
  local directory="$1"; shift
  (cd "$FIRMWARE" &&
    logged "$OUT/ota-build.log" idf.py -B "$directory" -DSDKCONFIG="$directory/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
      -DATTRACTAP_LOG_LEVEL=DEBUG -DATTRACTAP_TEST_HOOKS=ON -DATTRACTAP_BEEPER_DEFAULT=OFF \
      -DATTRACTAP_VERSION_OVERRIDE="$READER_OTA_VERSION" -DATTRACTAP_LAB_CA="$LAB_CA" "$@" ${READER_CMAKE_ARGS:-} \
      build)
  cp "$directory/attractap.bin" "$OUT/ota-app.bin"
}

# "Secure this reader" (ATT-1208) exists only for variants with a secure profile build: their plain build runs the
# conversion client (the firmware's CMakeLists.txt reads the same ATTRACTAP_SECURE_PROFILE_BUILD switch). The grep
# reads the variant file itself, not what it include()s: enough for the HIL places' variants.
secure_conversion() {
  grep -Eq '^[[:space:]]*set\(ATTRACTAP_SECURE_PROFILE_BUILD "?true"?\)' "$FIRMWARE/variants/$VARIANT.cmake" 2>/dev/null
}

build_reader() {
  if [[ "$READER_PROFILE" == secure-lab ]]; then
    local build="${READER_SECURE_BUILD:-}" built_here=
    if [[ -z "$build" ]]; then
      build="$FIRMWARE/build/hil-$VARIANT-secure-lab"
      (cd "$FIRMWARE" && python3 tools/build_individual_ca_certs.py >/dev/null &&
        logged "$OUT/reader-build.log" idf.py -B "$build" -DSDKCONFIG="$build/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
          -DATTRACTAP_LOG_LEVEL=DEBUG -DATTRACTAP_TEST_HOOKS=ON -DATTRACTAP_BEEPER_DEFAULT=OFF \
          -DATTRACTAP_VERSION_OVERRIDE= -DATTRACTAP_LAB_CA="$LAB_CA" \
          -DATTRACTAP_SECURE_PROFILE=ON -DATTRACTAP_SECURE_LAB=ON ${READER_CMAKE_ARGS:-} build)
      built_here=1
    elif [[ "$build" != /* ]]; then
      build="$PWD/$build"
    fi
    # Copy the ELF before the OTA build below rebuilds this directory (another version string, so another ELF and
    # build id): the coredump's build id is the flashed ELF's.
    cp "$build/attractap.elf" "$OUT/reader.elf" 2>/dev/null || true
    # Refuses anything but a lab secure build (a release-mode image would switch the reader to release mode for good).
    python3 "$FIRMWARE/tools/secure_lab_reader.py" hex --build-dir "$build" --output "$OUT/reader.hex" \
      >"$OUT/reader-sign.log"
    [[ -z "$built_here" ]] || build_ota_image "$build" -DATTRACTAP_SECURE_PROFILE=ON -DATTRACTAP_SECURE_LAB=ON
    return
  fi
  local build="$FIRMWARE/build/hil-$VARIANT"
  # For a variant with a secure profile, a plain lab image runs the "Secure this reader" conversion up to verify and
  # refuses every burn (ATT-1208): -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=ON. Its conversion client needs
  # sdkconfig.conversion, which ESP-IDF applies only to a fresh sdkconfig: an older build directory's sdkconfig is
  # dropped once.
  if secure_conversion; then
    grep -q '^CONFIG_SPI_FLASH_DANGEROUS_WRITE_ALLOWED=y' "$build/sdkconfig" 2>/dev/null || rm -f "$build/sdkconfig"
  fi
  (cd "$FIRMWARE" && python3 tools/build_individual_ca_certs.py >/dev/null &&
    logged "$OUT/reader-build.log" idf.py -B "$build" -DSDKCONFIG="$build/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
      -DATTRACTAP_LOG_LEVEL=DEBUG -DATTRACTAP_TEST_HOOKS=ON -DATTRACTAP_BEEPER_DEFAULT=OFF \
      -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=ON \
      -DATTRACTAP_CRASH_TRIGGER=ON -DATTRACTAP_VERSION_OVERRIDE= -DATTRACTAP_LAB_CA="$LAB_CA" ${READER_CMAKE_ARGS:-} \
      build)
  (cd "$build" && esptool --chip esp32s3 merge-bin -o "$OUT/reader.bin" @flash_args >/dev/null)
  # Copy the ELF before the OTA build rebuilds this directory (another version string, so another ELF and build id):
  # the reader runs this build, and its coredumps carry this ELF's build id.
  cp "$build/attractap.elf" "$OUT/reader.elf"
  build_ota_image "$build" -DATTRACTAP_CRASH_TRIGGER=ON -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=ON
}

# The unsigned release secure image of the variant, packaged like a release (secure_packaging.py), for the API to
# sign with the run's own keys. The plain reader only streams it into its inactive slot and staging: its
# stop-before-burn build refuses the burn, so this image never boots.
build_conversion() {
  [[ "$READER_PROFILE" == plain ]] || fail "the conversion image is for the plain profile only"
  secure_conversion || fail "$VARIANT has no secure profile build"
  local build="$FIRMWARE/build/hil-secure-$VARIANT"
  # The CA bundle (src/certs/, generated and not committed) comes from the same script as for the reader build: this
  # part runs on a runner of its own in CI.
  (cd "$FIRMWARE" && python3 tools/build_individual_ca_certs.py >/dev/null &&
    logged "$OUT/secure-build.log" idf.py -B "$build" -DSDKCONFIG="$build/sdkconfig" -DATTRACTAP_VARIANT="$VARIANT" \
      -DATTRACTAP_TEST_HOOKS=OFF -DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=OFF -DATTRACTAP_CRASH_TRIGGER=OFF \
      -DATTRACTAP_LAB_CA= -DATTRACTAP_SECURE_PROFILE=ON build)
  mkdir -p "$OUT/secure-images"
  (cd "$FIRMWARE" && python3 - "$build" "$OUT/secure-images" "$VARIANT" "$OUT/secure-image.json" <<'PY'
import json, sys
from secure_packaging import package_secure_images
build, out, variant, manifest = sys.argv[1:]
entry = package_secure_images(build, out, "hil", variant)
if entry is None:
    sys.exit("the secure build lacks the profile marker")
open(manifest, "w").write(json.dumps(entry))
PY
  )
}

build_emulator() {
  local emulator="$ROOT/apps/attractap/nfc-emulator"
  (cd "$emulator" && logged "$OUT/emulator-build.log" ./scripts/idf.sh build)
  (cd "$emulator/build" && esptool --chip esp32s3 merge-bin -o "$OUT/emulator.bin" @flash_args >/dev/null)
}

case "$PART" in
  reader) build_reader ;;
  conversion) build_conversion ;;
  emulator) build_emulator ;;
  *) fail "unknown part $PART (reader, conversion or emulator)" ;;
esac
