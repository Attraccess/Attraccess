#!/usr/bin/env python3
"""Build all shipped Attractap firmware variants with ESP-IDF (idf.py).

Produces firmware_output/ with, per variant:
  - {name}_{variant}.bin      merged image for the web serial flasher (offset 0x0)
  - {name}_{variant}_ota.bin  app-only image streamed over the websocket OTA
  - {name}_{variant}.elf      unstripped ELF for server-side coredump symbolication
plus firmwares.json — the manifest consumed by the API/frontend. The manifest
field set must stay stable; the flasher and OTA pipeline depend on it.

Variants that set `set(ATTRACTAP_RELEASE OFF)` are lab-only (e.g. the
hardware-lab parking images) and are never part of a release build. Build them
with --lab, which writes only their merged images to firmware_output_lab/.
Lab variants that also set `set(ATTRACTAP_SECURE_LAB "true")` are for device-lab
secure readers (ATT-1166): --lab signs them with the public lab key and writes
{name}.hex, an Intel HEX image that keeps the gaps between partitions, for
`esptool write-flash --encrypt`.

UNRELEASED_VARIANTS are built but not offered yet (hardware not tested): --unreleased builds them
(unreleased_firmware.py). A variant starts shipping by moving its name to RELEASE_VARIANTS.
"""

import argparse

import glob

import os

import re

import shlex

import shutil

import subprocess

import sys

# The packager lives next to this script; put its directory on the path so the script also loads
# when it is imported from elsewhere (CI tests, tooling) and not only when run from this directory.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from secure_packaging import package_secure_images  # noqa: E402
import radio_firmware as radio  # noqa: E402
import unreleased_firmware as unreleased  # noqa: E402

# IDF target per variant: `set(ATTRACTAP_IDF_TARGET "esp32")` in the variant file, esp32s3 otherwise
# (CMakeLists.txt applies the same default). It names the esptool --chip and the manifest's boardFamily.
DEFAULT_CHIP = "esp32s3"

BOARD_FAMILIES = {
    "esp32s3": "ESP32-S3",
    "esp32": "ESP32",
    "esp32p4": "ESP32-P4",
}

def extract_cmake_value(content, variable):
    """Extract `set(<variable> "<value>")` from a variant .cmake file."""
    match = re.search(rf'set\(\s*{re.escape(variable)}\s+"([^"]*)"\s*\)', content)
    return match.group(1) if match else None

def variant_chip(variant, content):
    """The variant's IDF target, which is also its esptool chip name."""
    chip = extract_cmake_value(content, "ATTRACTAP_IDF_TARGET") or DEFAULT_CHIP
    if chip not in BOARD_FAMILIES:
        raise ValueError(f"{variant}: unsupported ATTRACTAP_IDF_TARGET \"{chip}\" "
                         f"(supported: {', '.join(sorted(BOARD_FAMILIES))})")
    return chip

def is_release_variant(content):
    """Lab-only variants opt out with `set(ATTRACTAP_RELEASE OFF)`."""
    return not re.search(r'set\(\s*ATTRACTAP_RELEASE\s+"?OFF"?\s*\)', content, re.IGNORECASE)

def is_ble_bridge_variant(content):
    """BLE bridge variants define ATTRACTAP_BLE_BRIDGE=1 (headless BLE proxy, no NFC)."""
    return re.search(r"^\s*ATTRACTAP_BLE_BRIDGE=1\b", re.sub(r"#[^\n]*", "", content), re.MULTILINE) is not None

def flash_parameters(chip, flasher_args):
    """Flasher parameters for the manifest. The S3 readers keep the historically conservative values (the
    frontend esptool-js flasher behavior for them must not change); other chips use the image's own settings."""
    if chip == DEFAULT_CHIP:
        return {"flashMode": "dio", "flashFreq": "80m", "flashSize": "16MB"}
    settings = flasher_args["flash_settings"]
    return {"flashMode": settings["flash_mode"], "flashFreq": settings["flash_freq"],
            "flashSize": settings["flash_size"]}

def is_demo_variant(content):
    """Demo builds declare ATTRACTAP_FIRMWARE_VARIANT "demo" (CMakeLists.txt checks the same)."""
    return extract_cmake_value(content, "ATTRACTAP_FIRMWARE_VARIANT") == "demo"

def variant_bool_flag(variant, content, name):
    """`set(<name> "true"|"false")` in a variant file (absent = False). The value may
    be unquoted and in any case; anything else raises ValueError instead of being
    read as False, so a typo can't silently drop a variant's secure gate."""
    code = re.sub(r"#[^\n]*", "", content)
    matches = re.findall(rf'set\(\s*{re.escape(name)}(?:\s+"?([^"\s)]*)"?)?\s*\)', code)
    if not matches:
        if re.search(rf'\b{re.escape(name)}\b', code):
            raise ValueError(f"{variant}: cannot parse {name}; use set({name} \"true\") or \"false\"")
        return False
    if len(matches) > 1:
        raise ValueError(f"{variant}: {name} is set more than once")
    raw = matches[0]
    if raw.lower() not in ("true", "false"):
        raise ValueError(f"{variant}: {name} must be \"true\" or \"false\", got \"{raw}\"")
    return raw.lower() == "true"

def secure_profile_build_enabled(variant, content):
    """ATTRACTAP_SECURE_PROFILE_BUILD: the per-variant switch that makes
    build_firmwares.py build the secure profile and run its gates, in every CI
    stage (PR, main, release). Demo variants can never have it."""
    enabled = variant_bool_flag(variant, content, "ATTRACTAP_SECURE_PROFILE_BUILD")
    if enabled and is_demo_variant(content):
        raise ValueError(f"demo variant {variant} must not enable the secure profile build")
    return enabled

def secure_lab_variant(variant, content):
    """ATTRACTAP_SECURE_LAB: a lab-only variant built with the lab secure profile
    (the variant file also sets ATTRACTAP_SECURE_PROFILE). Never a release variant."""
    enabled = variant_bool_flag(variant, content, "ATTRACTAP_SECURE_LAB")
    if enabled and is_release_variant(content):
        raise ValueError(f"{variant} sets ATTRACTAP_SECURE_LAB but not ATTRACTAP_RELEASE OFF: "
                         "lab secure images must never ship")
    if enabled and not variant_bool_flag(variant, content, "ATTRACTAP_SECURE_PROFILE"):
        raise ValueError(f"{variant} sets ATTRACTAP_SECURE_LAB but not ATTRACTAP_SECURE_PROFILE")
    return enabled

def secure_profile_hardware_tested(variant, content):
    """ATTRACTAP_SECURE_PROFILE_HARDWARE_TESTED, carried into firmwares.json.
    Demo variants can never have it, and a variant can only be marked tested
    while CI builds and gates its secure profile."""
    tested = variant_bool_flag(variant, content, "ATTRACTAP_SECURE_PROFILE_HARDWARE_TESTED")
    if tested and is_demo_variant(content):
        raise ValueError(f"demo variant {variant} must not be marked secure-profile hardware-tested")
    if tested and not secure_profile_build_enabled(variant, content):
        raise ValueError(f"{variant} is marked secure-profile hardware-tested but ATTRACTAP_SECURE_PROFILE_BUILD "
                         "is not \"true\": CI would not build or gate the profile it advertises")
    return tested

def check_release_build(variant, build_dir, python_cmd):
    """Fail the release when lab-only code (crash trigger, test hooks) reached the image."""
    gate = os.path.join(FIRMWARE_DIR, "tools", "check_release_build.py")
    if subprocess.run([python_cmd, "-I", gate, build_dir]).returncode != 0:
        print(f"Error: Release build gate failed for variant '{variant}'", file=sys.stderr)
        sys.exit(1)

def build_secure_profile(variant, variant_path, python_cmd):
    """Build the secure profile of a non-demo variant and run its build gates
    (tools/check_secure_profile.py). Returns the build directory; the caller
    packages the unsigned images (secure_packaging.py). They must never be
    offered to the web flasher: the API signs them per installation (ATT-1205)."""
    build_dir, _, _ = build_variant(variant, variant_path, "ERROR", secure=True)
    check_release_build(variant, build_dir, python_cmd)
    gate = os.path.join(FIRMWARE_DIR, "tools", "check_secure_profile.py")
    if subprocess.run([python_cmd, "-I", gate, build_dir]).returncode != 0:
        print(f"Error: Secure profile gate failed for variant '{variant}'", file=sys.stderr)
        sys.exit(1)
    print(f"Secure profile gate passed for {variant}")
    return build_dir


def extract_build_id(firmware_bin_path, esptool_cmd, chip):
    """Best-effort: read app_elf_sha256 from the app image so the server can
    match the exact ELF to a coredump's build id. Returns lowercase hex or None."""
    if not os.path.exists(firmware_bin_path):
        return None
    # esptool v4 spells it `image_info --version 2`; v5 renamed the command and
    # dropped the flag. Try both.
    candidates = [
        [*esptool_cmd, "--chip", chip, "image_info", "--version", "2", firmware_bin_path],
        [*esptool_cmd, "--chip", chip, "image-info", firmware_bin_path],
    ]
    for info_cmd in candidates:
        try:
            result = subprocess.run(info_cmd, capture_output=True, text=True)
            output = (result.stdout or "") + "\n" + (result.stderr or "")
            match = re.search(r"(?:ELF file SHA256|app_elf_sha256)[^0-9a-fA-F]*([0-9a-fA-F]{64})", output)
            if not match:
                match = re.search(r"Validation hash[^0-9a-fA-F]*([0-9a-fA-F]{64})", output, re.IGNORECASE)
            if match:
                return match.group(1).lower()
        except Exception as e:
            print(f"Warning: build id extraction attempt failed: {e}")
    print(f"Warning: Could not extract build id from {firmware_bin_path}")
    return None

def run_merge_bin(esptool_cmd, out_path, flash_files, output_format=None, chip=DEFAULT_CHIP):
    """esptool merge_bin (v4) / merge-bin (v5); output_format "hex" writes Intel HEX."""
    for subcommand in ("merge_bin", "merge-bin"):
        merge_cmd = [*esptool_cmd, "--chip", chip, subcommand, "-o", out_path]
        if output_format:
            merge_cmd.extend(["--format", output_format])
        for offset, path in flash_files:
            merge_cmd.extend([offset, path])
        print(f"Running: {' '.join(merge_cmd)}")
        result = subprocess.run(merge_cmd, capture_output=True, text=True)
        if result.returncode == 0:
            return
        print(f"esptool {subcommand} failed (rc={result.returncode})")
        print(f"STDOUT: {result.stdout}")
        print(f"STDERR: {result.stderr}")
    print(f"Error: Failed to create merged firmware {out_path}")
    sys.exit(1)

FIRMWARE_DIR = os.path.dirname(os.path.abspath(__file__))

def resolve_python_command():
    """Pick a Python executable with fallback."""
    if sys.executable and os.path.exists(sys.executable):
        return sys.executable
    for cmd in ("python3", "python"):
        if shutil.which(cmd):
            return cmd
    return "python3"

def resolve_esptool_command(module="esptool"):
    """Find a working esptool invocation without assuming pip-installed
    packages in the system Python (which e.g. NixOS does not even ship pip
    for). Preference order:
      1. esptool on PATH (pip --user install, nixpkgs esptool, sourced IDF env)
      2. ESP-IDF's own Python virtualenv — the IDF installer always bundles
         esptool there ($IDF_PYTHON_ENV_PATH, or ~/.espressif/python_env/*)
      3. the current interpreter (works when esptool is importable here)
    """
    for cmd in (f"{module}.py", module):
        if shutil.which(cmd):
            return [cmd]

    idf_pythons = []
    env_path = os.environ.get("IDF_PYTHON_ENV_PATH")
    if env_path:
        idf_pythons.append(os.path.join(env_path, "bin", "python"))
    tools_path = os.environ.get("IDF_TOOLS_PATH", os.path.expanduser("~/.espressif"))
    idf_pythons.extend(sorted(
        glob.glob(os.path.join(tools_path, "python_env", "*", "bin", "python")),
        reverse=True,  # prefer the newest IDF env
    ))
    for python in idf_pythons:
        if os.path.exists(python):
            return [python, "-m", module]

    return [resolve_python_command(), "-m", module]

def generate_certificates(python_cmd):
    """Generate the adaptive-TLS CA certificate headers (src/certs/) before the
    build — the successor of the old PlatformIO `extra_scripts pre:` hook."""
    print("Generating CA certificates...")
    script = os.path.join(FIRMWARE_DIR, "tools", "build_individual_ca_certs.py")
    result = subprocess.run([python_cmd, script], cwd=FIRMWARE_DIR)
    if result.returncode != 0:
        print("Error: CA certificate generation failed")
        sys.exit(1)

def find_idf_export():
    """Locate ESP-IDF's export.sh so the script can bootstrap the IDF
    environment itself (nx invokes this script in a plain shell)."""
    candidates = [
        os.path.join(FIRMWARE_DIR, "..", "..", "..", ".tools", "esp-idf"),
        os.environ.get("IDF_PATH"),
        os.path.expanduser("~/esp/esp-idf"),
        os.path.expanduser("~/esp-idf"),
        "/opt/esp/idf",
    ]
    for candidate in candidates:
        if candidate and os.path.exists(os.path.join(candidate, "export.sh")):
            return os.path.join(candidate, "export.sh")
    return None

def run_idf(args):
    """Run idf.py from ESP-IDF's export.sh when it is available.

    idf.py refuses to run without cmake and ninja, but ESP-IDF's Linux
    installer marks both "on_request" (tools.json) and never installs them,
    assuming the system provides them — which e.g. NixOS does not. So when
    they are missing after export.sh, fetch them into the IDF tool set
    (~/.espressif) once and re-source.
    """
    export_script = find_idf_export()
    if not export_script:
        if shutil.which("idf.py") and shutil.which("cmake") and shutil.which("ninja"):
            return subprocess.run(["idf.py", *args]).returncode
        print("Error: idf.py needs cmake and ninja on PATH, and no ESP-IDF "
               "export.sh was found to install them from")
        return 1
    source_export = "source " + shlex.quote(export_script) + " >/dev/null"
    ensure_tools = (
        "if ! command -v cmake >/dev/null 2>&1 || ! command -v ninja >/dev/null 2>&1; then "
        'echo "cmake/ninja not found — installing them into the ESP-IDF tool set..."; '
        'python "$IDF_PATH/tools/idf_tools.py" install cmake ninja && ' + source_export + "; "
        "fi"
    )
    command = source_export + " && " + ensure_tools + " && idf.py " + " ".join(shlex.quote(a) for a in args)
    return subprocess.run(["bash", "-c", command]).returncode


import json

RELEASE_VARIANTS = [
    "attractap-touch",
    "attractap-touch-v2",
    "attractap-touch-demo",
    "attractap-touch-v2-demo",
    "attractap-bridge-gl-s10",
    # "attractap-lite-ethernet",
]

UNRELEASED_VARIANTS = [
    "attractap-touch-p4",
]

def read_variant(variant):
    variant_path = os.path.join("variants", variant + ".cmake")
    if not os.path.exists(variant_path):
        print(f"Error: unknown variant {variant} ({variant_path} does not exist)")
        sys.exit(1)
    with open(variant_path) as f:
        return variant_path, f.read()

def lab_variants():
    names = sorted(os.path.splitext(os.path.basename(path))[0]
                   for path in glob.glob(os.path.join("variants", "*.cmake")))
    return [name for name in names if not is_release_variant(read_variant(name)[1])]

def build_variant(variant, variant_path, log_level, secure=False):
    """Build one variant; returns (build_dir, flash_files, flasher_args).
    secure=True builds the ATT-1166 secure profile into build/<variant>-secure."""
    build_dir = os.path.join("build", variant + ("-secure" if secure else ""))
    # CMake caches absolute paths to the source tree and ESP-IDF checkout.
    # Reusing a build directory from another worktree can therefore make
    # the compiler read a different checkout, or fail with a stale cache.
    if os.path.exists(build_dir):
        print(f"Cleaning CMake build directory: {os.path.abspath(build_dir)}")
        shutil.rmtree(build_dir)
    sdkconfig_path = os.path.abspath(os.path.join(build_dir, "sdkconfig"))
    build_args = [
        "-B", build_dir,
        f"-DSDKCONFIG={sdkconfig_path}",
        f"-DATTRACTAP_VARIANT={variant}",
        f"-DATTRACTAP_LOG_LEVEL={log_level}",
        # Shipped images never contain the lab test hooks (nor the run-time stats they bring), the crash trigger,
        # the LVGL perf monitor or the device-lab CA and keep the beeper on.
        "-DATTRACTAP_TEST_HOOKS=OFF",
        # The lab's conversion stop-before-burn (ATT-1208) never reaches a shipped image.
        "-DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=OFF",
        "-DATTRACTAP_CRASH_TRIGGER=OFF",
        "-DATTRACTAP_LV_PERF_MONITOR=OFF",
        "-DATTRACTAP_LAB_CA=",
        "-DATTRACTAP_BEEPER_DEFAULT=ON",
        *(["-DATTRACTAP_SECURE_PROFILE=ON"] if secure else []),
        "build",
    ]
    print(f"Running: idf.py {' '.join(build_args)}")
    if run_idf(build_args) != 0:
        print(f"Error: Build failed for variant '{variant}'")
        sys.exit(1)

    # Flash layout from flasher_args.json (bootloader, partition table,
    # otadata initial image, app). The otadata image MUST be part of the
    # merged bin or freshly flashed devices boot-loop on garbage otadata.
    flasher_args_path = os.path.join(build_dir, "flasher_args.json")
    with open(flasher_args_path) as f:
        flasher_args = json.load(f)
    flash_files = sorted(
        ((offset, os.path.join(build_dir, rel_path))
         for offset, rel_path in flasher_args["flash_files"].items()),
        key=lambda item: int(item[0], 16),
    )

    print(f"Flash layout for {variant}:")
    for offset, path in flash_files:
        print(f"  {offset}: {os.path.relpath(path, build_dir)}")
        if not os.path.exists(path):
            print(f"Error: missing flash image {path}")
            sys.exit(1)
    if flasher_args["extra_esptool_args"]["chip"] == "esp32p4":
        app_bin = os.path.join(build_dir, flasher_args["app"]["file"])
        radio.check_app_headroom(variant, os.path.getsize(app_bin), radio.app_partition_size("partitions.csv"))
    return build_dir, flash_files, flasher_args

def prepare_output(name):
    output_dir = os.path.abspath(name)
    if os.path.exists(output_dir):
        print(f"Cleaning output directory: {output_dir}")
        shutil.rmtree(output_dir)
    os.makedirs(output_dir, exist_ok=True)
    return output_dir

def package_secure_lab(build_dir, out_path, esptool_cmd):
    """Sign a lab secure build with the lab key and merge it into Intel HEX.

    Every part, the bootloader included, must be written encrypted, so a single
    `write-flash --encrypt` can take the file. HEX keeps the gaps unwritten: an
    encrypted write of a raw merged image would also fill them (e.g. NVS) with
    encrypted 0xFF."""
    sys.path.insert(0, os.path.join(FIRMWARE_DIR, "tools"))
    import secure_lab_reader
    try:
        images = secure_lab_reader.flash_layout(build_dir)
    except secure_lab_reader.LabReaderError as e:
        print(f"Error: {e}")
        sys.exit(1)
    plain = [offset for offset, _, encrypted, _ in images if not encrypted]
    if plain:
        print(f"Error: {build_dir} has parts that are not written encrypted at {', '.join(plain)}")
        sys.exit(1)
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        try:
            signed = secure_lab_reader.signed_images(images, tmp, resolve_esptool_command("espsecure"))
        except secure_lab_reader.LabReaderError as e:
            print(f"Error: signing {build_dir} with the lab key failed: {e}")
            sys.exit(1)
        run_merge_bin(esptool_cmd, out_path, [(offset, path) for offset, path, _ in signed], "hex")

def build_lab(variants, esptool_cmd):
    """Lab-only images: merged binaries only, no release manifest."""
    if not variants:
        print("Error: No lab-only variants (set(ATTRACTAP_RELEASE OFF)) found in variants/")
        sys.exit(1)
    print(f"Lab variants: {variants}")
    output_dir = prepare_output("firmware_output_lab")
    for variant in variants:
        print(f"\n=== Building lab variant: {variant} ===")
        variant_path, content = read_variant(variant)
        if is_release_variant(content):
            print(f"Error: {variant_path} is a release variant; --lab builds only ATTRACTAP_RELEASE OFF variants")
            sys.exit(1)
        firmware_name = extract_cmake_value(content, "ATTRACTAP_FIRMWARE_NAME")
        if not firmware_name:
            print(f"Error: {variant_path} does not set: ATTRACTAP_FIRMWARE_NAME")
            sys.exit(1)
        # INFO keeps the reader-side logs readable on lab serial consoles.
        build_dir, flash_files, _ = build_variant(variant, variant_path, "INFO")
        if secure_lab_variant(variant, content):
            hex_path = os.path.join(output_dir, f"{firmware_name}.hex")
            package_secure_lab(build_dir, hex_path, esptool_cmd)
            print(f"Signed lab secure image created at: {hex_path}")
            continue
        merged_bin_path = os.path.join(output_dir, f"{firmware_name}.bin")
        run_merge_bin(esptool_cmd, merged_bin_path, flash_files, chip=variant_chip(variant, content))
        print(f"Merged lab image created at: {merged_bin_path}")
    print(f"\nLab build completed. Output in {output_dir}")

def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--lab", action="store_true",
                        help="build only lab-only variants (ATTRACTAP_RELEASE OFF) into firmware_output_lab/")
    parser.add_argument("--unreleased", action="store_true",
                        help="build the variants that are not offered yet into firmware_output_unreleased/")
    parser.add_argument("--variant", action="append", dest="variants",
                        help="restrict the build to this variant (repeatable)")
    args = parser.parse_args(argv)

    os.chdir(FIRMWARE_DIR)

    if not shutil.which("idf.py") and not find_idf_export():
        print("Error: ESP-IDF not found (idf.py not on PATH, no export.sh located). "
              "Install it with: INSTALL_ESP_IDF=true ./scripts/setup-dev-dependencies.sh",
              file=sys.stderr)
        sys.exit(1)

    python_cmd = resolve_python_command()
    esptool_cmd = resolve_esptool_command()

    if args.unreleased:
        unreleased.build(sys.modules[__name__], args.variants or UNRELEASED_VARIANTS, esptool_cmd, python_cmd)
        return

    if args.lab:
        build_lab(args.variants or lab_variants(), esptool_cmd)
        return

    with open("version.txt") as f:
        firmware_version = f.read().strip().splitlines()[0]
    print(f"Firmware version: {firmware_version}")

    generate_certificates(python_cmd)

    variants = []
    for name in args.variants or RELEASE_VARIANTS:
        variant_path, content = read_variant(name)
        if not is_release_variant(content):
            # Never bundle lab-only images, even if listed by mistake.
            print(f"Skipping lab-only variant {name} (ATTRACTAP_RELEASE OFF)")
            continue
        if name in UNRELEASED_VARIANTS:
            print(f"Skipping unreleased variant {name} (build it with --unreleased)")
            continue
        variants.append((name, variant_path, content))

    if not variants:
        print("Error: No release variants to build")
        sys.exit(1)

    # Validate the hardware-tested flags before any expensive build starts.
    secure_tested_by_variant = {}
    secure_build_by_variant = {}
    chip_by_variant = {}
    for variant, _, content in variants:
        try:
            secure_build_by_variant[variant] = secure_profile_build_enabled(variant, content)
            secure_tested_by_variant[variant] = secure_profile_hardware_tested(variant, content)
            chip_by_variant[variant] = variant_chip(variant, content)
            if secure_build_by_variant[variant] and chip_by_variant[variant] != DEFAULT_CHIP:
                raise ValueError(f"{variant}: the secure profile is only available for {DEFAULT_CHIP}")
        except ValueError as error:
            print(f"Error: {error}", file=sys.stderr)
            sys.exit(1)
    print(f"Found variants: {[v for v, _, _ in variants]}")

    output_dir = prepare_output("firmware_output")
    if "esp32p4" in chip_by_variant.values():
        radio.build(run_idf)

    firmware_info = []

    for variant, variant_path, content in variants:
        print(f"\n=== Building variant: {variant} ===")

        firmware_name = extract_cmake_value(content, "ATTRACTAP_FIRMWARE_NAME")
        friendly_name = extract_cmake_value(content, "ATTRACTAP_FIRMWARE_FRIENDLY_NAME")
        firmware_variant = extract_cmake_value(content, "ATTRACTAP_FIRMWARE_VARIANT")
        variant_friendly_name = extract_cmake_value(content, "ATTRACTAP_FIRMWARE_VARIANT_FRIENDLY_NAME")

        secure_tested = secure_tested_by_variant[variant]
        chip = chip_by_variant[variant]

        missing = [n for n, v in [
            ("ATTRACTAP_FIRMWARE_NAME", firmware_name),
            ("ATTRACTAP_FIRMWARE_FRIENDLY_NAME", friendly_name),
            ("ATTRACTAP_FIRMWARE_VARIANT", firmware_variant),
            ("ATTRACTAP_FIRMWARE_VARIANT_FRIENDLY_NAME", variant_friendly_name),
        ] if not v]
        if missing:
            print(f"Error: {variant_path} does not set: {', '.join(missing)}")
            sys.exit(1)

        # ERROR is the production runtime log level.
        build_dir, flash_files, flasher_args = build_variant(variant, variant_path, "ERROR")
        check_release_build(variant, build_dir, python_cmd)

        app_bin = os.path.join(build_dir, flasher_args["app"]["file"])
        elf_path = os.path.join(build_dir, "attractap.elf")

        firmware_filename = f"{firmware_name}_{firmware_variant}.bin"
        merged_bin_path = os.path.join(output_dir, firmware_filename)
        print(f"Creating merged firmware for {variant}...")
        run_merge_bin(esptool_cmd, merged_bin_path, flash_files, chip=chip)
        print(f"Merged firmware created at: {merged_bin_path}")

        # Unstripped ELF so the server can symbolicate coredumps
        elf_filename = f"{firmware_name}_{firmware_variant}.elf"
        build_id = None
        if os.path.exists(elf_path):
            shutil.copyfile(elf_path, os.path.join(output_dir, elf_filename))
            print(f"ELF copied to: {os.path.join(output_dir, elf_filename)}")
            build_id = extract_build_id(app_bin, esptool_cmd, chip)
            print(f"  Build id: {build_id}")
        else:
            elf_filename = None
            print(f"Warning: ELF not found at {elf_path}; symbolication will be unavailable for {variant}")

        # App-only OTA image (no bootloader/partitions)
        ota_filename = f"{firmware_name}_{firmware_variant}_ota.bin"
        shutil.copyfile(app_bin, os.path.join(output_dir, ota_filename))
        print(f"OTA app image copied to: {os.path.join(output_dir, ota_filename)}")

        firmware_info.append({
            "name": firmware_name,
            "friendlyName": friendly_name,
            "variant": firmware_variant,
            "variantFriendlyName": variant_friendly_name,
            "version": firmware_version,
            "boardFamily": BOARD_FAMILIES[chip],
            "filename": firmware_filename,
            "filenameOTA": ota_filename,
            "elfFilename": elf_filename,
            "buildId": build_id,
            "chip": chip,
            # Gate for the admin "Secure this reader" action (ATT-1166).
            "secureProfileHardwareTested": secure_tested,
            # Headless BLE proxy without NFC (ATT-1315): the flasher warns about the opened-case setup.
            "bleBridge": is_ble_bridge_variant(content),
            **flash_parameters(chip, flasher_args),
        })

        if secure_build_by_variant[variant]:
            print(f"\n=== Building secure profile: {variant} ===")
            secure_dir = build_secure_profile(variant, variant_path, python_cmd)
            secure_image = package_secure_images(secure_dir, output_dir, firmware_name, firmware_variant)
            if secure_image:
                firmware_info[-1]["secureImage"] = secure_image

    with open(os.path.join(output_dir, "firmwares.json"), "w") as f:
        json.dump({"firmwares": firmware_info}, f, indent=2)

    print(f"\nBuild completed. Output in {output_dir}")
    print(f"Total variants built: {len(firmware_info)}")

if __name__ == "__main__":
    main()
