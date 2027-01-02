"""build_firmwares.py --unreleased: merged, app-only and ELF images of variants that are not offered yet.

No manifest, so nothing here reaches the web flasher, the server image or an OTA update.
"""

import os
import shutil
import sys

import radio_firmware as radio

def build(tools, variants, esptool_cmd, python_cmd):
    """tools is the running build_firmwares module."""
    unknown = [name for name in variants if name not in tools.UNRELEASED_VARIANTS]
    if unknown:
        print(f"Error: {', '.join(unknown)} is not in UNRELEASED_VARIANTS", file=sys.stderr)
        sys.exit(1)
    tools.generate_certificates(python_cmd)
    output_dir = tools.prepare_output("firmware_output_unreleased")
    radio.build(tools.run_idf)
    for variant in variants:
        print(f"\n=== Building unreleased variant: {variant} ===")
        variant_path, content = tools.read_variant(variant)
        name = (f"{tools.extract_cmake_value(content, 'ATTRACTAP_FIRMWARE_NAME')}_"
                f"{tools.extract_cmake_value(content, 'ATTRACTAP_FIRMWARE_VARIANT')}")
        build_dir, flash_files, flasher_args = tools.build_variant(variant, variant_path, "ERROR")
        tools.check_release_build(variant, build_dir, python_cmd)
        tools.run_merge_bin(esptool_cmd, os.path.join(output_dir, f"{name}.bin"), flash_files,
                            chip=tools.variant_chip(variant, content))
        shutil.copyfile(os.path.join(build_dir, flasher_args["app"]["file"]),
                        os.path.join(output_dir, f"{name}_ota.bin"))
        shutil.copyfile(os.path.join(build_dir, "attractap.elf"), os.path.join(output_dir, f"{name}.elf"))
        # For the first flash of a blank ESP32-C5 over its test points; later the reader updates it itself.
        radio.merge(tools.run_merge_bin, esptool_cmd, os.path.join(output_dir, f"{name}_c5.bin"))
    print(f"\nBuild completed. Output in {output_dir}")
