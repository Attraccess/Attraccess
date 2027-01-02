"""The ESP32-C5 radio firmware (radio-c5/) of ESP32-P4 variants: built first and embedded in the reader's app."""

import json
import os
import shutil
import sys

PROJECT = "radio-c5"
BUILD_DIR = os.path.join("build", PROJECT)
IMAGE = os.path.join(BUILD_DIR, "attractap_c5.bin")
# Free share of the app slot an ESP32-P4 image (with the radio image inside) has to keep.
MIN_APP_HEADROOM = 0.10

def build(run_idf):
    """The ESP32-C5's firmware, once per run."""
    if os.path.exists(BUILD_DIR):
        shutil.rmtree(BUILD_DIR)
    args = ["-C", PROJECT, "-B", os.path.abspath(BUILD_DIR),
            f"-DSDKCONFIG={os.path.abspath(os.path.join(BUILD_DIR, 'sdkconfig'))}", "build"]
    print(f"Running: idf.py {' '.join(args)}")
    if run_idf(args) != 0 or not os.path.exists(IMAGE):
        print("Error: Build failed for the ESP32-C5 radio firmware")
        sys.exit(1)

def merge(run_merge_bin, esptool_cmd, out_path):
    """The radio chip's complete image (bootloader, partitions, app), written at offset 0x0."""
    with open(os.path.join(BUILD_DIR, "flasher_args.json")) as f:
        flasher_args = json.load(f)
    flash_files = sorted(((offset, os.path.join(BUILD_DIR, path))
                          for offset, path in flasher_args["flash_files"].items()),
                         key=lambda item: int(item[0], 16))
    run_merge_bin(esptool_cmd, out_path, flash_files, chip="esp32c5")

def app_partition_size(partitions_csv):
    """Size of the smallest app slot in a partition table."""
    sizes = []
    with open(partitions_csv) as f:
        for line in f:
            fields = [field.strip() for field in line.split("#")[0].split(",")]
            if len(fields) >= 5 and fields[1] == "app":
                sizes.append(int(fields[4], 0))
    return min(sizes)

def check_app_headroom(variant, app_size, slot_size):
    free = slot_size - app_size
    print(f"App slot of {variant}: {app_size} of {slot_size} bytes used, {free * 100 / slot_size:.1f} % free")
    if free < slot_size * MIN_APP_HEADROOM:
        print(f"Error: {variant} leaves less than {MIN_APP_HEADROOM:.0%} of its app slot free", file=sys.stderr)
        sys.exit(1)
