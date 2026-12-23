---
name: rich-content-presentation
description: Choose and compose visual text cards, comparisons, ordered steps, flow and architecture diagrams for chat explanations. Use when the rich_content visualizer is available and layout or interaction materially improves understanding.
metadata:
  tags: visualization, learning
---

# Rich content presentation

Use the rich_content renderer through the available visualization tool (show_visualization in ordinary chat). Confirm that the renderer appears in the current catalog before using it. For a simple answer, or when the visualization tool is unavailable, answer in text.

The catalog defines the exact component contract. Pass a single JSON object directly as the `payload` argument, with Card or Col at the root. The tool's title is the outer card heading; normally omit the root Card title and reserve distinct titles for nested sections.

## Select the form for the task

| Need | Compose |
| --- | --- |
| Parallel concepts or learning categories | Grid of Metric (label, value, description, optional semantic icon) or small Card blocks |
| Comparison of several indicators | Grid of Metric with semantic tones, followed by a brief interpretation or List |
| Important conclusion and grouped details | Card with Header, Badge, highlighted Metric, Table and Divider |
| Options with consistent criteria | Table with aligned columns and rows; use short labels and relevant evidence |
| Ordered process with additional explanation | Steps with one title and description per item; optionally set expanded to the index of the initially opened step |
| Connected algorithm, process or layered architecture | Flow with explicit direction, nodes, edges and optional named groups; two Flow blocks can compare before and after |
| Optional ungraded knowledge check | Quiz with a question, distinct options, zero-based correct_index and explanation revealed after checking |
| Explore parameter choices | Configurator with a title, distinct field IDs, labels, distinct options and zero-based initial selections; the preview reflects the learner's current choices |

For a long learning explanation, plan the presentation at the level of major ideas. A comparison table, a relationship diagram and a process comparison can belong to different sections of the same answer. Use a separate show_visualization call at each relevant section (normally two or three when the answer has multiple distinct visual opportunities). Keep each block coherent. Simple facts and brief answers work well as text. Use two or three columns for comparable items and provide short, readable labels. A Metric value may be a short concept name (e.g. DAU / MAU), not just a number. Choose tones according to meaning, not numeric signs. Avoid inventing data, status or conclusions.

For example, in an ELI5 explanation of why products expose a CLI, a Grid or Table can explain API, CLI, MCP, Skill and GUI, a Flow can show how an agent reaches the underlying service through these interfaces, and two labeled Flow diagrams can compare a traditional chat answer with tool-assisted execution. Place each visual next to its explanation. These structures work without invented statistics.

In a Flow, use distinct IDs for every node and group (for example, `service` and `group_service`). Each edge must reference existing node IDs, and each node's optional group must reference an existing group ID.

Use Quiz for low-stakes practice when immediate feedback helps. Keep the answer out of surrounding prose until learners can try the question. Configurator previews data locally; explain the meaning of choices and use identifiers suitable for the configuration being taught.

If the learner requests a specific interactive activity, reserve a card for it before adding optional visuals. The chat tool accepts at most four cards in a turn. A related Configurator and Quiz can be children of one Card, with a Divider between them.

For Quiz or Configurator, set `ask_tutor: true` when a learner may benefit from discussing their answer or selected values. The application adds a follow-up button and drafts a question in the chat composer using the current values. The learner decides whether to send it. Use the existing `ask_user` tool instead when the Agent must pause for an answer before continuing its current task.

## Example
For the tool title "Network reliability", use a single rich_content payload like:

```json
{"_type":"Card","children":[{"_type":"Grid","columns":2,"children":[{"_type":"Metric","label":"Availability","value":"99.9%","icon":"shield","tone":"positive"},{"_type":"Metric","label":"Error rate","value":"1.2%","icon":"activity","tone":"warning"}]},{"_type":"Text","value":"Review the causes of errors before increasing traffic."}]}
```

Keep exact implementation constraints in the catalog. Write a short introduction and add interpretation that helps the learner use the result. Avoid restating each card entry in prose or splitting ordinary paragraphs into decorative cards.
