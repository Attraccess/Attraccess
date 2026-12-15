"""hil/give-back-place.sh gives back only this job's place and reservations (the V1 and V2 jobs share a host)."""

import os
from pathlib import Path
import subprocess

import pytest

SCRIPT = Path(__file__).parents[1] / "hil" / "give-back-place.sh"
pytestmark = pytest.mark.skipif(not SCRIPT.is_file(), reason="hil/give-back-place.sh is not part of this package build")

RESERVATIONS = """\
Reservation 'AAAA1111':
  owner: runner/runner
  token: AAAA1111
  state: allocated
  filters:
    main: name=attractap-touch-1
  allocations:
    main: attractap-touch-1
Reservation 'BBBB2222':
  owner: runner/runner
  token: BBBB2222
  state: allocated
  filters:
    main: name=attractap-touch-v2-1
  allocations:
    main: attractap-touch-v2-1
Reservation 'CCCC3333':
  owner: other-host/runner
  token: CCCC3333
  state: waiting
  filters:
    main: name=attractap-touch-1
Reservation 'DDDD4444':
  owner: runner/runner
  token: DDDD4444
  state: waiting
  filters:
    main: name=attractap-touch-10
"""


def run(tmp_path, place, holder):
    log = tmp_path / "calls.log"
    (tmp_path / "reservations.txt").write_text(RESERVATIONS)
    client = tmp_path / "labgrid-client"
    client.write_text(f"""#!/bin/sh
echo "$@" >> '{log}'
case "$*" in
  *" show") [ -n '{holder}' ] && echo "  acquired: {holder}" ;;
  reservations) cat '{tmp_path / "reservations.txt"}' ;;
esac
exit 0
""")
    client.chmod(0o755)
    result = subprocess.run(
        ["bash", str(SCRIPT)], capture_output=True, text=True, timeout=30,
        env={"PATH": f"{tmp_path}:{os.environ['PATH']}", "LG_PLACE_NAME": place, "GITHUB_RUNNER_HOST": "runner"})
    assert result.returncode == 0, result.stderr
    return log.read_text().splitlines()


def test_cancels_only_the_reservation_of_its_own_place(tmp_path):
    calls = run(tmp_path, "attractap-touch-1", "")
    assert [c for c in calls if c.startswith("cancel")] == ["cancel-reservation AAAA1111"]


def test_other_job_place_reservation_stays(tmp_path):
    calls = run(tmp_path, "attractap-touch-v2-1", "")
    assert [c for c in calls if c.startswith("cancel")] == ["cancel-reservation BBBB2222"]


def test_releases_a_place_held_by_this_runner(tmp_path):
    calls = run(tmp_path, "attractap-touch-1", "runner/abc")
    assert "-p attractap-touch-1 release --kick" in calls


def test_keeps_a_place_held_by_someone_else(tmp_path):
    calls = run(tmp_path, "attractap-touch-1", "other-host/abc")
    assert not any("release" in c for c in calls)
