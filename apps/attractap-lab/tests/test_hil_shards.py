"""HIL_SHARD splits the HIL suite over the lab readers: every test runs somewhere, board checks run everywhere."""

import ast
import importlib.util
from pathlib import Path

import pytest

HIL = Path(__file__).parents[1] / "hil"
pytestmark = pytest.mark.skipif(not (HIL / "shards.py").is_file(), reason="hil/ is not part of this package build")


@pytest.fixture(scope="module")
def hil():
    spec = importlib.util.spec_from_file_location("hil_shards", HIL / "shards.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def hil_tests():
    """Every ``module.py::test_name`` of the HIL suite, without parameters."""
    found = set()
    for path in sorted(HIL.glob("test_*.py")):
        for node in ast.parse(path.read_text()).body:
            if isinstance(node, ast.FunctionDef) and node.name.startswith("test_"):
                found.add(f"{path.name}::{node.name}")
    return found


def test_every_module_is_placed_on_purpose(hil):
    modules = {name.split("::")[0] for name in hil_tests()}
    assert modules <= set(hil.PLACEMENT), f"place these in shards.PLACEMENT: {sorted(modules - set(hil.PLACEMENT))}"


def test_test_entries_name_existing_tests(hil):
    tests = hil_tests()
    for key in hil.PLACEMENT:
        if "::" in key:
            assert key.split("[")[0] in tests, f"PLACEMENT names a test that does not exist: {key}"


@pytest.mark.parametrize("count", [2, 3, 4])
def test_each_test_runs_on_at_least_one_shard_and_board_checks_on_all(hil, count):
    for name in hil_tests():
        shards = hil.shards_of(name, count)
        assert shards and shards <= set(range(count)), (name, shards)
        if hil.PLACEMENT.get(name, hil.PLACEMENT.get(name.split("::")[0])) == hil.EVERY_READER:
            assert shards == set(range(count)), name


def test_parameterised_ids_take_their_own_entry(hil):
    bad_magic = "test_ota.py::test_rejected_image_leaves_the_reader_on_the_old_version[bad-magic]"
    signature = "test_ota.py::test_rejected_image_leaves_the_reader_on_the_old_version[wrong-signature]"
    assert hil.shards_of(f"hil/{bad_magic}", 3) == {1}
    assert hil.shards_of(f"hil/{signature}", 3) == {2}


def test_a_new_module_gets_a_stable_shard(hil):
    assert hil.shards_of("hil/test_brand_new.py::test_x", 3) == hil.shards_of("hil/test_brand_new.py::test_y", 3)
    assert len(hil.shards_of("hil/test_brand_new.py::test_x", 3)) == 1


@pytest.mark.parametrize("value", ["3/3", "-1/3", "x", "1/0"])
def test_a_bad_shard_is_refused(hil, value):
    with pytest.raises(ValueError):
        hil.parse_shard(value)


def test_no_shard_runs_everything(hil):
    assert hil.parse_shard("") is None and hil.parse_shard(None) is None
    assert hil.parse_shard("2/3") == (2, 3)
