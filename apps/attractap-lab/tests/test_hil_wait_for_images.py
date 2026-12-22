"""hil/wait-for-images.sh waits for the image jobs a HIL job flashes, and fails when one of them failed."""

import os
from pathlib import Path
import subprocess

import pytest

SCRIPT = Path(__file__).parents[1] / "hil" / "wait-for-images.sh"
pytestmark = pytest.mark.skipif(not SCRIPT.is_file(), reason="hil/wait-for-images.sh is not part of this package build")


def run(tmp_path, polls, images="{touch-plain,emulator}", wait_seconds="30"):
    """Runs the script against a fake gh that answers each poll with the next of ``polls`` (job name, status,
    conclusion rows), then keeps answering with the last."""
    for index, rows in enumerate(polls):
        (tmp_path / f"poll{index}.tsv").write_text("".join("\t".join(row) + "\n" for row in rows))
    gh = tmp_path / "gh"
    gh.write_text(f"""#!/bin/sh
n=$(cat '{tmp_path}/count' 2>/dev/null || echo 0)
echo $((n + 1)) > '{tmp_path}/count'
[ "$n" -lt {len(polls) - 1} ] || n={len(polls) - 1}
echo "$@" >> '{tmp_path}/calls.log'
cat '{tmp_path}'/poll$n.tsv
""")
    gh.chmod(0o755)
    env = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}", "IMAGES": images,
           "GITHUB_REPOSITORY": "Attraccess/Attraccess", "GITHUB_RUN_ID": "42",
           "HIL_IMAGES_WAIT_SECONDS": wait_seconds, "HIL_IMAGES_POLL_SECONDS": "0"}
    return subprocess.run(["bash", str(SCRIPT)], capture_output=True, text=True, timeout=30, env=env)


DONE = ("completed", "success")


def test_waits_until_its_images_are_built(tmp_path):
    result = run(tmp_path, [
        [("attractap-lab-hil / images (touch-plain)", "in_progress", ""), ("attractap-lab-hil / images (emulator)", *DONE)],
        [("attractap-lab-hil / images (touch-plain)", *DONE), ("attractap-lab-hil / images (emulator)", *DONE)],
    ])
    assert result.returncode == 0, result.stdout + result.stderr
    assert "Waiting for touch-plain (in_progress)" in result.stdout
    assert "Images ready: touch-plain emulator" in result.stdout
    assert "runs/42/jobs?filter=latest" in (tmp_path / "calls.log").read_text()


def test_ignores_the_images_of_other_readers(tmp_path):
    result = run(tmp_path, [[
        ("images (touch-plain)", *DONE), ("images (emulator)", *DONE),
        ("images (touch-v2-secure-lab)", "completed", "failure"), ("images (touch-v2-plain)", "in_progress", ""),
    ]])
    assert result.returncode == 0, result.stdout + result.stderr


def test_a_failed_image_fails_the_job(tmp_path):
    result = run(tmp_path, [[("images (touch-plain)", "completed", "failure"), ("images (emulator)", *DONE)]])
    assert result.returncode == 1
    assert "The touch-plain image job ended with failure" in result.stdout


def test_a_similar_name_is_not_the_image(tmp_path):
    # The name must match whole: "images (v2-touch-plain)" is not the touch-plain image.
    result = run(tmp_path, [[("images (v2-touch-plain)", *DONE), ("images (emulator)", *DONE)]], wait_seconds="0")
    assert result.returncode == 1
    assert "touch-plain (not started)" in result.stdout


def test_gives_up_after_the_wait(tmp_path):
    result = run(tmp_path, [[("images (touch-plain)", "queued", ""), ("images (emulator)", *DONE)]], wait_seconds="0")
    assert result.returncode == 1
    assert "Still waiting for images after 0s: touch-plain (queued)" in result.stdout
