"""hil/run.sh refuses a reader profile that does not fit the place, before it builds anything, and publishes the flashed ELF."""

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

import pytest

RUN_SH = Path(__file__).parents[1] / "hil" / "run.sh"
pytestmark = pytest.mark.skipif(not RUN_SH.is_file(), reason="hil/run.sh is not part of this package build")


def run(tmp_path, env, place_output=None, run_sh=RUN_SH, timeout=30):
    """Run run.sh with a stand-in labgrid-client that prints ``place_output`` for `show` (None: fails).

    The stand-ins go first on PATH, also ahead of a PATH in ``env``, so a real labgrid-client is never reached.
    """
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    client = bin_dir / "labgrid-client"
    if place_output is None:
        client.write_text("#!/bin/sh\necho 'coordinator unavailable' >&2\nexit 1\n")
    else:
        (tmp_path / "place.txt").write_text(place_output)
        client.write_text(f"#!/bin/sh\ncat '{tmp_path / 'place.txt'}'\n")
    client.chmod(0o755)
    # run.sh only checks that LAB_PYTHON imports labgrid and pytest; the test's own
    # interpreter may not (Nix check phase), so a stand-in answers yes.
    lab_python = bin_dir / "lab-python"
    lab_python.write_text("#!/bin/sh\nexit 0\n")
    lab_python.chmod(0o755)
    result = subprocess.run(
        ["bash", str(run_sh)], cwd=run_sh.parents[1], capture_output=True, text=True, timeout=timeout,
        env={"LAB_PYTHON": str(lab_python), "TMPDIR": str(tmp_path), **env,
             "PATH": f"{bin_dir}:{env.get('PATH', os.environ['PATH'])}"})
    return result.returncode, result.stderr


def place(tags):
    return f"Place 'x':\n  comment: test\n  tags: {tags}\n  matches:\n    lab/x/*\n"


SECURE_TAGS = "board=attractap-secure-lab, profile=secure-lab, variant=attractap-touch-v2-secure-lab"


def test_unknown_profile(tmp_path):
    assert run(tmp_path, {"READER_PROFILE": "release"}) == (1, "READER_PROFILE must be plain or secure-lab\n")


def test_secure_lab_builds_its_own_image(tmp_path):
    code, stderr = run(tmp_path, {"READER_PROFILE": "secure-lab", "READER_IMAGE": "/tmp/reader.bin"})
    assert code == 1 and "builds its own signed image" in stderr


def test_plain_image_is_refused_on_the_secure_place(tmp_path):
    code, stderr = run(tmp_path, {"LG_PLACE_NAME": "attractap-touch-v2-secure-1"}, place(SECURE_TAGS))
    assert code == 1
    assert "attractap-touch-v2-secure-1 is a secure-lab reader, but READER_PROFILE=plain" in stderr


@pytest.mark.parametrize("tags", ["board=attractap, profile=plain, variant=attractap-touch-v2", "board=attractap"])
def test_secure_lab_is_refused_on_a_plain_place(tmp_path, tags):
    code, stderr = run(tmp_path, {"READER_PROFILE": "secure-lab", "LG_PLACE_NAME": "attractap-touch-v2-1"},
                       place(tags))
    assert code == 1
    assert "attractap-touch-v2-1 is a plain reader, but READER_PROFILE=secure-lab" in stderr


def test_unreadable_place_stops_the_run(tmp_path):
    code, stderr = run(tmp_path, {"READER_PROFILE": "secure-lab"})
    assert code == 1 and "Cannot read place attractap-touch-v2-secure-1" in stderr


def test_matching_place_goes_on_to_the_build(tmp_path):
    # Past the place check, the build needs ESP-IDF, which this PATH lacks.
    code, stderr = run(tmp_path, {"READER_PROFILE": "secure-lab"}, place(SECURE_TAGS))
    assert code == 1 and "Source ESP-IDF export.sh first" in stderr


VARIANTS = Path(__file__).parents[2] / "attractap" / "firmware" / "variants"


def scratch_build(tmp_path):
    """Stand-ins for the build tools and a scratch checkout (run.sh builds under its ROOT, never the real tree).

    Each idf.py call is logged to ``idf-calls.txt``; the pnpm stand-in (the API start) keeps what the API would index
    and its environment, then fails so run.sh stops. Returns the copied run.sh and the environment to run it with.
    """
    bin_dir = tmp_path / "stubs"
    bin_dir.mkdir()
    # idf.py stand-in: its "ELF" names the version it was built with, so each build differs.
    (bin_dir / "idf.py").write_text(
        f'#!/bin/sh\necho "$*" >>\'{tmp_path / "idf-calls.txt"}\'\n'
        'while [ $# -gt 0 ]; do case "$1" in -B) dir="$2";; -DATTRACTAP_VERSION_OVERRIDE=*) v="${1#*=}";; esac; shift; done\n'
        'mkdir -p "$dir"; printf "elf:%s" "$v" >"$dir/attractap.elf"; printf "bin" >"$dir/attractap.bin"; printf "" >"$dir/flash_args"\n')
    (bin_dir / "esptool").write_text("#!/bin/sh\nwhile [ $# -gt 0 ]; do [ \"$1\" = -o ] && : >\"$2\"; shift; done\n")
    (bin_dir / "pnpm").write_text(f"#!/bin/sh\ncp -r \"$ATTRACTAP_FIRMWARE_ASSETS_DIR\" '{tmp_path / 'published'}'\n"
                                  f"env >'{tmp_path / 'api-env.txt'}'\nexit 1\n")
    for stub in ("idf.py", "esptool", "pnpm"):
        (bin_dir / stub).chmod(0o755)
    root = tmp_path / "checkout"
    (root / "apps/attractap-lab/hil").mkdir(parents=True)
    (root / "apps/attractap-lab/real-cards").mkdir()
    (root / "apps/attractap-lab/real-cards/wiretap.cjs").write_text("")
    (root / "apps/attractap/firmware/tools").mkdir(parents=True)
    (root / "apps/attractap/firmware/tools/build_individual_ca_certs.py").write_text("")
    (root / "apps/attractap/firmware/version.txt").write_text("9.9.9\n")
    variants = root / "apps/attractap/firmware/variants"
    if VARIANTS.is_dir():
        shutil.copytree(VARIANTS, variants)
    else:  # the Nix package build holds apps/attractap-lab only: the two HIL variants' switch, as the firmware sets it
        variants.mkdir()
        (variants / "attractap-touch-v2.cmake").write_text('set(ATTRACTAP_SECURE_PROFILE_BUILD "true")\n')
        (variants / "attractap-touch.cmake").write_text('set(ATTRACTAP_SECURE_PROFILE_BUILD "false")\n')
    # secure_packaging stand-in: the stub build has no secure app to package, so it returns a made-up manifest entry.
    (root / "apps/attractap/firmware/secure_packaging.py").write_text(
        "def package_secure_images(build, out, name, variant):\n    return {'variant': variant}\n")
    run_sh = root / "apps/attractap-lab/hil/run.sh"
    shutil.copy(RUN_SH, run_sh)
    shutil.copy(RUN_SH.with_name("build-images.sh"), run_sh.with_name("build-images.sh"))
    env = {"PATH": f"{bin_dir}:{os.environ['PATH']}", "EMULATOR_IMAGE": "/dev/null",
           "HIL_DATABASE_URL": "postgres://hil:hil@127.0.0.1:5432/hil"}
    return run_sh, env


@pytest.mark.parametrize("variant, converted", [("attractap-touch-v2", True), ("attractap-touch", False)])
def test_secure_conversion_only_for_variants_with_a_secure_profile(tmp_path, variant, converted):
    """Touch V1 has no secure profile: no secure image build, no lab env for the API, its sdkconfig kept (ATT-1208)."""
    run_sh, env = scratch_build(tmp_path)
    sdkconfig = run_sh.parents[3] / f"apps/attractap/firmware/build/hil-{variant}/sdkconfig"
    sdkconfig.parent.mkdir(parents=True)
    sdkconfig.write_text("CONFIG_IDF_TARGET=\"esp32s3\"\n")  # an older build directory, without sdkconfig.conversion
    code, _ = run(tmp_path, {**env, "LG_PLACE_NAME": f"{variant}-1"},
                  place(f"board=attractap, profile=plain, variant={variant}"), run_sh)
    assert code == 1
    secure_builds = [call for call in (tmp_path / "idf-calls.txt").read_text().splitlines()
                     if "-DATTRACTAP_SECURE_PROFILE=ON" in call]
    # The pnpm stand-in (the API start) runs after the secure image build and its packaging.
    api_env = (tmp_path / "api-env.txt").read_text().splitlines()
    lab_env = "ATTRACTAP_CONVERSION_LAB_STOP_BEFORE_BURN=true" in api_env
    if converted:
        assert len(secure_builds) == 1 and f"-DATTRACTAP_VARIANT={variant}" in secure_builds[0]
        assert lab_env and not sdkconfig.exists()
    else:
        assert secure_builds == [] and not lab_env and sdkconfig.exists()


def test_inherited_lab_env_never_reaches_the_api(tmp_path):
    """Only run.sh's own stop-before-burn build relaxes the API's release-build gate, not the caller's shell."""
    run_sh, env = scratch_build(tmp_path)
    code, _ = run(tmp_path, {**env, "LG_PLACE_NAME": "attractap-touch-1",
                             "ATTRACTAP_CONVERSION_LAB_STOP_BEFORE_BURN": "true"},
                  place("board=attractap, profile=plain, variant=attractap-touch"), run_sh)
    assert code == 1
    api_env = (tmp_path / "api-env.txt").read_text().splitlines()
    assert not any(line.startswith("ATTRACTAP_CONVERSION_LAB_STOP_BEFORE_BURN=") for line in api_env)


def test_published_elf_is_the_flashed_build_not_the_ota_rebuild(tmp_path):
    """The OTA build rewrites the reader's build directory; the symbols published for coredumps must stay the flashed ELF's."""
    run_sh, env = scratch_build(tmp_path)
    # NO_CONVERSION_BUILD: this test is about the published ELF, not the "Secure this reader" image build.
    env["NO_CONVERSION_BUILD"] = "1"
    code, _ = run(tmp_path, env, place("board=attractap, profile=plain, variant=attractap-touch-v2"), run_sh)
    published = tmp_path / "published"
    assert code == 1
    assert (published / "hil-reader.elf").read_bytes() == b"elf:"  # the base build has no version override
    manifest = json.loads((published / "firmwares.json").read_text())
    assert manifest["firmwares"][0]["buildId"] == hashlib.sha256(b"elf:").hexdigest()


@pytest.mark.skipif(shutil.which("openssl") is None, reason="needs the openssl command line tool")
def test_wss_refuses_an_image_without_the_lab_ca(tmp_path):
    image = tmp_path / "reader.bin"
    image.write_bytes(b"\xe9 an image built without -DATTRACTAP_LAB_CA")
    # Generating the RSA-4096 lab root alone can take tens of seconds on a busy machine.
    code, stderr = run(tmp_path, {"HIL_WSS": "1", "LAB_TLS_DIR": str(tmp_path / "lab-tls"), "READER_IMAGE": str(image)},
                       place("board=attractap, profile=plain, variant=attractap-touch-v2"), timeout=300)
    assert code == 1 and "needs reader images that trust the lab CA" in stderr
    assert (tmp_path / "lab-tls" / "ca.pem").exists()
    # A reader image with the CA does not help when the update image lacks it.
    image.write_bytes(b"\xe9" + (tmp_path / "lab-tls" / "ca.pem").read_bytes())
    ota = tmp_path / "ota-app.bin"
    ota.write_bytes(b"\xe9 an update image built without -DATTRACTAP_LAB_CA")
    (tmp_path / "again").mkdir()
    code, stderr = run(tmp_path / "again", {"HIL_WSS": "1", "LAB_TLS_DIR": str(tmp_path / "lab-tls"),
                                            "READER_IMAGE": str(image), "READER_OTA_IMAGE": str(ota)},
                       place("board=attractap, profile=plain, variant=attractap-touch-v2"), timeout=300)
    assert code == 1 and f"{ota} does not trust the lab CA" in stderr
