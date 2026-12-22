"""Agent-loop submission tool for validated visualization envelopes."""

from __future__ import annotations

import json
from typing import Any

from deeptutor.core.context import UnifiedContext
from deeptutor.core.tool_protocol import BaseTool, ToolDefinition, ToolParameter, ToolResult

from .protocol import (
    REQUESTED_VISUALIZER_KEY,
    VISUALIZATION_RESULT_KEY,
    RendererRef,
    VisualizationEnvelope,
    VisualizationInteraction,
    VisualizationPayload,
    VisualizationPresentation,
)
from .registry import VisualizerRegistry, get_visualizer_registry

INLINE_VISUALIZER_IDS = frozenset({"chartjs", "calculator", "rich_content"})
INLINE_VISUALIZATION_KEY = "inline_visualization"
MAX_INLINE_VISUALIZATIONS = 4
MAX_INLINE_ENVELOPE_BYTES = 12 * 1024


class SubmitVisualizationTool(BaseTool):
    """Commit a validated visualization envelope to the canvas."""

    inline = False

    def get_definition(self) -> ToolDefinition:
        return ToolDefinition(
            name="show_visualization" if self.inline else "submit_visualization",
            description=(
                "Show a structured card, explanatory diagram, chart or interactive calculator "
                "within the chat answer when it makes the explanation easier to understand. "
                "Choose an available native visualizer and supply its complete payload. "
                "Continue the explanation after the card. Repair validation errors before retrying."
                if self.inline
                else "Validate and submit one complete visualization to DeepTutor's canvas. "
                "Call this after choosing an installed visualizer and generating its exact "
                "payload. If validation fails, repair the payload and call again."
            ),
            parameters=[
                ToolParameter(
                    name="visualizer",
                    type="string",
                    description=(
                        "Installed visualization type to render. Use one exact id "
                        "from the visualization protocol in the system prompt."
                    ),
                ),
                ToolParameter(
                    name="payload",
                    type="object" if self.inline else "string",
                    description=(
                        "Complete JSON object in the selected type's declared schema. "
                        "Supply the object directly as the tool argument."
                        if self.inline
                        else "Complete raw payload in the selected type's declared format. "
                        "Do not wrap it in Markdown fences."
                    ),
                    sensitive=self.inline,
                ),
                ToolParameter(name="title", type="string", description="Short title."),
                ToolParameter(
                    name="description",
                    type="string",
                    description="One sentence explaining what to explore or notice.",
                ),
                ToolParameter(
                    name="alt_text",
                    type="string",
                    description="Accessible description of the important visual content.",
                ),
            ],
        )

    async def execute(self, **kwargs: Any) -> ToolResult:
        context = kwargs.get("_visualize_context")
        if not isinstance(context, UnifiedContext):
            return ToolResult(content="Visualization context is unavailable.", success=False)
        registry = kwargs.get("_visualizer_registry")
        if not isinstance(registry, VisualizerRegistry):
            registry = get_visualizer_registry()

        visualizer_id = str(kwargs.get("visualizer") or "").strip().lower()
        if self.inline:
            if not context.metadata.get("inline_visualizations"):
                return ToolResult(content="Inline visualizations are unavailable.", success=False)
            if visualizer_id not in INLINE_VISUALIZER_IDS:
                available = ", ".join(
                    item.manifest.id
                    for item in registry.agentic()
                    if item.manifest.id in INLINE_VISUALIZER_IDS
                )
                return ToolResult(
                    content=(
                        f"Choose an available native inline visualizer: {available}"
                        if available
                        else "No native inline visualizers are available."
                    ),
                    success=False,
                )
            if (
                context.extension(INLINE_VISUALIZATION_KEY).get("count", 0)
                >= MAX_INLINE_VISUALIZATIONS
            ):
                return ToolResult(content="Inline visualization limit reached.", success=False)
        requested = (
            str(
                kwargs.get("_requested_visualizer")
                or context.metadata.get(REQUESTED_VISUALIZER_KEY)
                or "auto"
            )
            .strip()
            .lower()
        )
        if requested != "auto" and visualizer_id != requested:
            return ToolResult(
                content=(
                    f"The user fixed the visualization type to '{requested}', but the "
                    f"submission used '{visualizer_id}'. Regenerate it as '{requested}'."
                ),
                success=False,
            )
        plugin = registry.get(visualizer_id)
        if plugin is None or not plugin.manifest.agentic:
            available = ", ".join(
                item.manifest.id
                for item in registry.agentic()
                if not self.inline or item.manifest.id in INLINE_VISUALIZER_IDS
            )
            return ToolResult(
                content=f"Visualizer '{visualizer_id}' is unavailable. Available: {available}",
                success=False,
            )

        payload = kwargs.get("payload")
        if self.inline and isinstance(payload, dict):
            try:
                payload = json.dumps(
                    payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False
                )
            except (TypeError, ValueError, RecursionError):
                return ToolResult(
                    content="The visualization payload must be valid JSON.", success=False
                )
        ok, data, error = plugin.validate_payload(str(payload or ""))
        if not ok:
            return ToolResult(
                content=(
                    f"{plugin.manifest.display_name} payload validation failed: {error}. "
                    "Repair the concrete issue and submit the complete payload again."
                ),
                success=False,
                metadata={"visualizer": visualizer_id, "validation_error": error},
            )

        entry_url = ""
        if plugin.manifest.render_target == "iframe":
            entry_url = (
                f"/api/visualizers/{plugin.manifest.id}/assets/{plugin.manifest.renderer_entry}"
            )
        envelope = VisualizationEnvelope(
            render_type=plugin.manifest.id,
            renderer=RendererRef(
                id=plugin.manifest.id,
                version=plugin.manifest.version,
                target=plugin.manifest.render_target,
                native_renderer=plugin.manifest.native_renderer,
                entry_url=entry_url,
            ),
            payload=VisualizationPayload(format=plugin.manifest.payload_format, data=data),
            presentation=VisualizationPresentation(
                title=str(kwargs.get("title") or "").strip()[:160],
                description=str(kwargs.get("description") or "").strip()[:1000],
                alt_text=str(kwargs.get("alt_text") or "").strip()[:2000],
            ),
            interaction=VisualizationInteraction(
                events=["prompt", "resize"] if plugin.manifest.render_target == "iframe" else [],
            ),
            fallback={"renderer": "svg"} if visualizer_id != "svg" else {},
        )
        data = envelope.model_dump(mode="json")
        if self.inline:
            try:
                size = len(json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8"))
            except (ValueError, UnicodeError):
                return ToolResult(content="Inline payload must contain valid JSON.", success=False)
            if size > MAX_INLINE_ENVELOPE_BYTES:
                return ToolResult(
                    content="Inline visualization is too large. Simplify the payload and retry.",
                    success=False,
                )
            state = context.extension(INLINE_VISUALIZATION_KEY)
            state["count"] = state.get("count", 0) + 1
            return ToolResult(
                content=f"Visualization accepted: {envelope.presentation.title}. Continue the answer.",
                metadata={INLINE_VISUALIZATION_KEY: data},
            )
        context.metadata[VISUALIZATION_RESULT_KEY] = data
        return ToolResult(
            content=(
                f"Visualization accepted as {visualizer_id}. The canvas payload is committed."
            ),
            terminate_turn=True,
            metadata={
                "visualizer": visualizer_id,
                "schema_version": envelope.schema_version,
                "visualization_submitted": True,
            },
        )


class ShowVisualizationTool(SubmitVisualizationTool):
    """Render a native card and let the ordinary chat loop continue."""

    inline = True


VISUALIZER_TOOL_TYPES: tuple[type[BaseTool], ...] = (SubmitVisualizationTool, ShowVisualizationTool)

__all__ = ["ShowVisualizationTool", "SubmitVisualizationTool", "VISUALIZER_TOOL_TYPES"]
