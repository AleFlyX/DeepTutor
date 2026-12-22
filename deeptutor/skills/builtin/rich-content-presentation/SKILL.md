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

Prefer one coherent card with several components instead of many disconnected decorations. Use two or three columns for comparable items and provide short, readable labels. A Metric value may be a short concept name (e.g. DAU / MAU), not just a number. Choose tones according to meaning, not numeric signs. Avoid inventing data, status or conclusions.

## Example
For the tool title "Network reliability", use a single rich_content payload like:

```json
{"_type":"Card","children":[{"_type":"Grid","columns":2,"children":[{"_type":"Metric","label":"Availability","value":"99.9%","icon":"shield","tone":"positive"},{"_type":"Metric","label":"Error rate","value":"1.2%","icon":"activity","tone":"warning"}]},{"_type":"Text","value":"Review the causes of errors before increasing traffic."}]}
```

Keep exact implementation constraints in the catalog. Write a short introduction and add interpretation that helps the learner use the result. Avoid restating each card entry in prose or splitting ordinary paragraphs into decorative cards.
