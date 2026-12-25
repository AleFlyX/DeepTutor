"""A clean source checkout need not contain the generated router index."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
_SPEC = importlib.util.spec_from_file_location(
    "check_content", ROOT / "docs/scripts/check_content.py"
)
assert _SPEC and _SPEC.loader
check_content = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(check_content)


def test_static_reference_check_does_not_require_generated_router_index(monkeypatch):
    real_is_file = Path.is_file

    def no_router_index(path):
        if path == ROOT / "deeptutor/api/router_index.json":
            return False
        return real_is_file(path)

    monkeypatch.setattr(Path, "is_file", no_router_index)
    contract = check_content.load_contract()
    assert check_content.check_generated_reference(contract) == []
    with pytest.raises(SystemExit, match="Router index missing"):
        check_content.check_generated_reference(contract, check_route_index=True)


def test_docs_surface_checks_regenerated_routes_and_snapshot():
    workflow = yaml.load(
        (ROOT / ".github/workflows/docs-surface.yml").read_text(encoding="utf-8"),
        Loader=yaml.BaseLoader,
    )
    paths = workflow["on"]["pull_request"]["paths"]
    configuration = json.loads(
        (ROOT / ".github/docs-surface-paths.json").read_text(encoding="utf-8")
    )
    assert paths == configuration["surface"]
    assert {
        "scripts/build_router_index.py",
        "deeptutor/api/router_index.py",
        "docs/scripts/check_content.py",
        "docs/scripts/generate_reference.py",
        "docs/pages/*/docs/developers/reference/http-api.md",
    } <= set(paths)
    steps = workflow["jobs"]["check"]["steps"]
    commands = "\n".join(step.get("run", "") for step in steps)
    assert commands.index("uv pip install") < commands.index("scripts/build_router_index.py")
    assert commands.index("scripts/build_router_index.py") < commands.index(
        "docs/scripts/check_content.py route-index"
    )
    assert "scripts/export_docs_surface.py --check" in commands
    assert all("steps.changes.outputs.surface" not in step.get("if", "") for step in steps)
