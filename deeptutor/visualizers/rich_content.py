"""Bounded, declarative component trees for native conversational UI."""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, model_validator
from typing_extensions import TypeAliasType

MAX_RICH_CONTENT_BYTES = 12 * 1024
MAX_RICH_CONTENT_DEPTH = 8
MAX_RICH_CONTENT_NODES = 80

Title = Annotated[str, Field(min_length=1, max_length=160)]
TextValue = Annotated[str, Field(min_length=1, max_length=600)]
Identifier = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9_]{0,31}$")]
Tone = Literal["neutral", "positive", "negative", "warning", "info"]
Icon = Literal[
    "users",
    "repeat",
    "target",
    "activity",
    "heart",
    "wallet",
    "gauge",
    "shield",
    "book",
    "check",
    "clock",
    "chart",
    "lightbulb",
    "layers",
    "code",
    "database",
]


class Component(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Card(Component):
    kind: Literal["Card"] = Field(alias="_type")
    title: Title | None = None
    children: list[Node] = Field(min_length=1, max_length=16)


class Col(Component):
    kind: Literal["Col"] = Field(alias="_type")
    children: list[Node] = Field(min_length=1, max_length=16)


class Row(Component):
    kind: Literal["Row"] = Field(alias="_type")
    children: list[Node] = Field(min_length=1, max_length=8)


class Grid(Component):
    kind: Literal["Grid"] = Field(alias="_type")
    columns: int = Field(ge=1, le=4)
    children: list[Node] = Field(min_length=1, max_length=16)


class Header(Component):
    kind: Literal["Header"] = Field(alias="_type")
    text: Title


class Text(Component):
    kind: Literal["Text"] = Field(alias="_type")
    value: TextValue


class Caption(Component):
    kind: Literal["Caption"] = Field(alias="_type")
    value: TextValue


class Badge(Component):
    kind: Literal["Badge"] = Field(alias="_type")
    value: Title
    tone: Tone | None = None


class Metric(Component):
    kind: Literal["Metric"] = Field(alias="_type")
    label: Title
    value: Title
    description: TextValue | None = None
    icon: Icon | None = None
    tone: Tone | None = None


class TableColumn(Component):
    label: Title


TableRow = Annotated[list[Annotated[str, Field(max_length=300)]], Field(min_length=1, max_length=6)]


class Table(Component):
    kind: Literal["Table"] = Field(alias="_type")
    columns: list[TableColumn] = Field(min_length=1, max_length=6)
    rows: list[TableRow] = Field(min_length=1, max_length=30)

    @model_validator(mode="after")
    def validate_row_width(self) -> Table:
        if any(len(row) != len(self.columns) for row in self.rows):
            raise ValueError("every table row must have exactly one cell per column")
        return self


class List(Component):
    kind: Literal["List"] = Field(alias="_type")
    items: list[TextValue] = Field(min_length=1, max_length=16)


class Divider(Component):
    kind: Literal["Divider"] = Field(alias="_type")


class Step(Component):
    title: Title
    description: TextValue


class Steps(Component):
    kind: Literal["Steps"] = Field(alias="_type")
    items: list[Step] = Field(min_length=1, max_length=16)
    expanded: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_expanded_step(self) -> Steps:
        if self.expanded is not None and self.expanded >= len(self.items):
            raise ValueError("expanded must be a zero-based index of an existing step")
        return self


class Quiz(Component):
    kind: Literal["Quiz"] = Field(alias="_type")
    question: TextValue
    options: list[Title] = Field(min_length=2, max_length=6)
    correct_index: int = Field(ge=0)
    explanation: TextValue
    ask_tutor: bool | None = None

    @model_validator(mode="after")
    def validate_options(self) -> Quiz:
        if len(set(self.options)) != len(self.options) or self.correct_index >= len(self.options):
            raise ValueError("quiz options must be distinct and correct_index must name an option")
        return self


class ConfigurationField(Component):
    id: Identifier
    label: Title
    options: list[Title] = Field(min_length=2, max_length=8)
    initial: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def validate_options(self) -> ConfigurationField:
        if len(set(self.options)) != len(self.options) or self.initial >= len(self.options):
            raise ValueError("field options must be distinct and initial must name an option")
        return self


class Configurator(Component):
    kind: Literal["Configurator"] = Field(alias="_type")
    title: Title
    fields: list[ConfigurationField] = Field(min_length=1, max_length=8)
    ask_tutor: bool | None = None

    @model_validator(mode="after")
    def validate_fields(self) -> Configurator:
        if len({field.id for field in self.fields}) != len(self.fields):
            raise ValueError("configuration field IDs must be unique")
        return self


class FlowNode(Component):
    id: Identifier
    label: Title
    tone: Tone | None = None
    group: Identifier | None = None


class FlowEdge(Component):
    source: Identifier
    target: Identifier
    label: Title | None = None


class FlowGroup(Component):
    id: Identifier
    label: Title
    tone: Tone | None = None


class Flow(Component):
    kind: Literal["Flow"] = Field(alias="_type")
    direction: Literal["TB", "LR"]
    nodes: list[FlowNode] = Field(min_length=1, max_length=30)
    edges: list[FlowEdge] = Field(max_length=50)
    groups: list[FlowGroup] | None = Field(default=None, max_length=12)

    @model_validator(mode="after")
    def validate_references(self) -> Flow:
        node_ids = {node.id for node in self.nodes}
        groups = self.groups or []
        group_ids = {group.id for group in groups}
        if (
            len(node_ids) != len(self.nodes)
            or len(group_ids) != len(groups)
            or node_ids & group_ids
        ):
            raise ValueError("flow node and group IDs must be unique")
        if any(node.group is not None and node.group not in group_ids for node in self.nodes):
            raise ValueError("flow nodes must reference an existing group")
        if any(edge.source not in node_ids or edge.target not in node_ids for edge in self.edges):
            raise ValueError("flow edge endpoints must reference existing nodes")
        return self


Node = TypeAliasType(
    "Node",
    Annotated[
        Card
        | Col
        | Row
        | Grid
        | Header
        | Text
        | Caption
        | Badge
        | Metric
        | Table
        | List
        | Divider
        | Steps
        | Quiz
        | Configurator
        | Flow,
        Field(discriminator="kind"),
    ],
)

RichContent = TypeAdapter(Node)


def rich_content_schema() -> dict[str, Any]:
    """The model's catalog and the validator share the same component contract."""
    schema = RichContent.json_schema()
    # Restrict the entry point while keeping the recursive child definitions
    # generated from the same component union.
    return {
        "$defs": schema["$defs"],
        "oneOf": [{"$ref": "#/$defs/Card"}, {"$ref": "#/$defs/Col"}],
    }


def validate_rich_content(raw: str) -> tuple[bool, Any, str]:
    try:
        if len(raw.encode("utf-8")) > MAX_RICH_CONTENT_BYTES:
            return False, None, f"presentation exceeds {MAX_RICH_CONTENT_BYTES} bytes"
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        return (
            False,
            None,
            f"rich_content JSON is invalid at line {exc.lineno}, column {exc.colno}: {exc.msg}",
        )
    except (ValueError, RecursionError, UnicodeError):
        return False, None, "rich_content must contain a complete, valid JSON object"

    if not isinstance(data, dict) or data.get("_type") not in ("Card", "Col"):
        return False, None, "the root component must be Card or Col"

    # Enforce traversal bounds before recursively validating component props.
    pending = [(data, 1)]
    count = 0
    while pending:
        node, depth = pending.pop()
        if depth > MAX_RICH_CONTENT_DEPTH:
            return False, None, f"component nesting exceeds {MAX_RICH_CONTENT_DEPTH} levels"
        count += 1
        if count > MAX_RICH_CONTENT_NODES:
            return False, None, f"presentation exceeds {MAX_RICH_CONTENT_NODES} components"
        if isinstance(node, dict) and isinstance(node.get("children"), list):
            pending.extend((child, depth + 1) for child in node["children"])

    try:
        payload = RichContent.validate_python(data)
    except ValidationError as exc:
        first_error = exc.errors(include_input=False, include_url=False)[0]
        location = ".".join(str(part) for part in first_error["loc"]) or "root"
        return False, None, f"{location}: {first_error['msg']}"
    return True, RichContent.dump_python(payload, mode="json", by_alias=True, exclude_none=True), ""
