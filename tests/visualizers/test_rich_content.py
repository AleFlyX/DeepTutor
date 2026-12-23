from __future__ import annotations

import json

from jsonschema.validators import validator_for
import pytest

from deeptutor.core.context import UnifiedContext
from deeptutor.visualizers.protocol import VISUALIZATION_RESULT_KEY
from deeptutor.visualizers.rich_content import rich_content_schema, validate_rich_content
from deeptutor.visualizers.tool import ShowVisualizationTool
from tests.visualizers.test_registry_and_tool import _registry


def _parse(payload):
    return validate_rich_content(json.dumps(payload, ensure_ascii=False))


def _card(child):
    return {"_type": "Card", "children": [child]}


def _flow():
    return {
        "_type": "Flow",
        "direction": "TB",
        "nodes": [
            {"id": "input", "label": "Input", "group": "client"},
            {"id": "result", "label": "Answer", "tone": "positive"},
        ],
        "groups": [{"id": "client", "label": "Browser"}],
        "edges": [{"source": "input", "target": "result", "label": "request"}],
    }


def test_rich_content_supports_composed_learning_explanations():
    tree = {
        "_type": "Col",
        "children": [
            {
                "_type": "Card",
                "title": "Product metrics",
                "children": [
                    {
                        "_type": "Grid",
                        "columns": 2,
                        "children": [
                            {
                                "_type": "Metric",
                                "label": "Active users",
                                "value": "+30%",
                                "icon": "users",
                                "tone": "positive",
                                "description": "How many people use the product",
                            },
                            {
                                "_type": "Metric",
                                "label": "Complaints",
                                "value": "+25%",
                                "tone": "negative",
                            },
                        ],
                    },
                    {"_type": "Header", "text": "Interpretation"},
                    {"_type": "Text", "value": "Growth alone is insufficient."},
                    {"_type": "List", "items": ["Check retention", "Compare user experience"]},
                    {"_type": "Divider"},
                    {"_type": "Badge", "value": "Primary metric", "tone": "info"},
                    {
                        "_type": "Table",
                        "columns": [{"label": "Metric"}, {"label": "Purpose"}],
                        "rows": [["D7", "Retention"], ["NPS", "Satisfaction"]],
                    },
                ],
            },
            {
                "_type": "Steps",
                "items": [
                    {"title": "Observe", "description": "Collect evidence"},
                    {"title": "Review", "description": "Evaluate the evidence"},
                ],
                "expanded": 1,
            },
            _flow(),
        ],
    }

    schema = rich_content_schema()
    validator_for(schema)(schema).validate(tree)
    ok, data, error = _parse(tree)
    assert ok, error
    assert data == tree


def test_rich_content_validates_interactive_learning_components():
    quiz = {
        "_type": "Quiz",
        "question": "Which interface is terminal-based?",
        "options": ["GUI", "CLI"],
        "correct_index": 1,
        "explanation": "CLI accepts commands in a terminal.",
    }
    config = {
        "_type": "Configurator",
        "title": "Model settings",
        "fields": [{"id": "effort", "label": "Reasoning", "options": ["low", "high"]}],
    }
    tree = {"_type": "Card", "children": [quiz, config]}
    schema = rich_content_schema()
    validator_for(schema)(schema).validate(tree)
    ok, data, error = _parse(tree)
    assert ok, error
    assert data["children"][0] == quiz
    assert data["children"][1]["fields"][0]["initial"] == 0
    assert not _parse(_card({**quiz, "correct_index": 2}))[0]
    assert not _parse(_card({**quiz, "options": ["CLI", "CLI"]}))[0]
    field = config["fields"][0]
    assert not _parse(_card({**config, "fields": [field, field]}))[0]
    assert not _parse(_card({**config, "fields": [{**field, "initial": 2}]}))[0]
    assert not _parse(_card({**config, "fields": [{**field, "options": ["low", "low"]}]}))[0]
    assert not _parse(_card({**config, "action": {"tool": "exec"}}))[0]
    assert _parse(_card({**config, "ask_tutor": True}))[0]
    assert _parse(_card({**quiz, "ask_tutor": True}))[0]
    assert not _parse(_card({**quiz, "ask_tutor": "true"}))[0]


@pytest.mark.parametrize(
    "child",
    [
        {"_type": "Html", "value": "<script>1</script>"},
        {"_type": "Text", "value": "hi", "href": "https://example.com"},
        {"_type": "Metric", "label": "Rate", "value": "2%", "icon": "arbitrary_icon"},
        {"_type": "Grid", "columns": 0, "children": [{"_type": "Text", "value": "one"}]},
        {"_type": "Table", "columns": [{"label": "Value"}], "rows": [["1", "extra"]]},
        {"_type": "Steps", "items": [{"title": "Step", "description": "Details"}], "expanded": 1},
        {**_flow(), "nodes": [{"id": "x;click", "label": "unsafe"}]},
        {**_flow(), "nodes": [{"id": "input", "label": "A"}, {"id": "input", "label": "B"}]},
        {**_flow(), "nodes": [{"id": "input", "label": "A", "group": "missing"}]},
        {**_flow(), "edges": [{"source": "input", "target": "missing"}]},
    ],
)
def test_rich_content_rejects_invalid_components(child):
    ok, data, error = _parse(_card(child))
    assert not ok
    assert data is None
    assert error


def test_rich_content_rejects_noncontainer_root_and_bounds_tree():
    assert not _parse({"_type": "Text", "value": "hello"})[0]
    assert not validate_rich_content("{")[0]
    nested = {"_type": "Text", "value": "hello"}
    for _ in range(8):
        nested = {"_type": "Col", "children": [nested]}
    assert "nesting" in _parse(nested)[2]
    wide = _card(
        {
            "_type": "Col",
            "children": [
                {
                    "_type": "Grid",
                    "columns": 2,
                    "children": [{"_type": "Text", "value": "item"} for _ in range(16)],
                }
                for _ in range(5)
            ],
        }
    )
    assert "components" in _parse(wide)[2]
    oversized = {"_type": "Col", "children": [{"_type": "Text", "value": "学" * 600}] * 8}
    assert "bytes" in _parse(oversized)[2]


@pytest.mark.asyncio
async def test_rich_content_registers_and_commits_nonterminal_inline_card(tmp_path):
    registry = _registry(tmp_path)
    plugin = registry.get("rich_content")
    assert plugin.manifest.native_renderer == "rich_content"
    payload = _card({"_type": "Steps", "items": [{"title": "Discover", "description": "Observe"}]})
    kwargs = {
        "_visualize_context": UnifiedContext(
            active_capability="chat", metadata={"inline_visualizations": True}
        ),
        "_visualizer_registry": registry,
        "visualizer": "rich_content",
        "payload": json.dumps(payload),
        "title": "Discovery process",
    }

    tool = ShowVisualizationTool()
    result = await tool.execute(**kwargs)
    assert result.success and not result.terminate_turn
    assert VISUALIZATION_RESULT_KEY not in kwargs["_visualize_context"].metadata
    envelope = result.metadata["inline_visualization"]
    assert envelope["render_type"] == envelope["renderer"]["native_renderer"] == "rich_content"
    assert envelope["payload"]["data"] == payload

    registry.set_enabled("rich_content", False)
    disabled = await tool.execute(**kwargs)
    assert not disabled.success
    available = disabled.content.split("Available:", 1)[1]
    assert "rich_content" not in available
    assert "html" not in available
