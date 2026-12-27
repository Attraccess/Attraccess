#!/usr/bin/env bash
# Builds and tests the app without a signing identity, as CI does: see README.md.
set -euo pipefail
cd "$(dirname "$0")"

usage="Usage: $0 build | test <simulator name or ID> | ipa"

xcode() {
  xcodebuild -project AttraccessCompanion.xcodeproj -scheme AttraccessCompanion -derivedDataPath build "$@"
}

case "${1:-}" in
  build)
    xcode -destination 'generic/platform=iOS Simulator' build
    ;;
  test)
    simulator="${2:?$usage}"
    if [[ "$simulator" =~ ^[0-9A-F-]{36}$ ]]; then destination="id=$simulator"; else destination="platform=iOS Simulator,name=$simulator"; fi
    # Nearly every test needs the main thread. Side by side they only wait for each other, on a slow runner for a minute.
    xcode -destination "$destination" -parallel-testing-enabled NO test
    ;;
  ipa)
    if [[ -e Config/Signing.xcconfig ]]; then
      echo 'Config/Signing.xcconfig would put your own bundle ID into the IPA: move it away first.' >&2
      exit 1
    fi
    xcode -configuration Release -destination 'generic/platform=iOS' build \
      CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=
    rm -rf build/ipa
    mkdir -p build/ipa/Payload
    cp -R build/Build/Products/Release-iphoneos/AttraccessCompanion.app build/ipa/Payload/
    (cd build/ipa && zip -qry AttraccessCompanion-unsigned.ipa Payload)
    echo "$PWD/build/ipa/AttraccessCompanion-unsigned.ipa"
    ;;
  *)
    echo "$usage" >&2
    exit 2
    ;;
esac
