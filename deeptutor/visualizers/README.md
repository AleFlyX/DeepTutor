# DeepTutor visualizer package protocol

A visualizer type is a declarative agent contract plus a canvas renderer. User
packages are zip archives with this shape:

```text
fraction_tiles.zip
├── visualizer.json
├── index.html
├── renderer.js
└── renderer.css
```

`visualizer.json` describes when the agent should choose the type, the payload
it must generate, and the iframe entry point:

```json
{
  "id": "fraction_tiles",
  "version": "1.0.0",
  "display_name": "Fraction Tiles",
  "description": "Interactive comparison of fractions.",
  "subjects": ["mathematics"],
  "intents": ["compare", "explore"],
  "render_target": "iframe",
  "renderer_entry": "index.html",
  "payload_format": "application/json",
  "payload_kind": "json",
  "payload_schema": {
    "type": "object",
    "required": ["fractions"],
    "properties": {
      "fractions": {
        "type": "array",
        "items": {"type": "string"},
        "minItems": 1
      }
    },
    "additionalProperties": false
  },
  "prompt": "Return equivalent fractions that directly answer the learner's request."
}
```

Imported packages are intentionally declarative: they cannot ship Python or
register backend code. Their renderer runs in a script-only sandbox with no
network access. Local JSON Schema is validated before a payload reaches the
canvas; remote schema references are rejected.

When the iframe loads, the host sends:

```js
{
  type: "deeptutor:visualization:render",
  schema_version: "deeptutor.visualization/v1",
  renderer,
  payload,
  presentation,
  interaction
}
```

The renderer may send two messages back to its parent:

```js
parent.postMessage({
  type: "deeptutor:visualization:resize",
  height: document.documentElement.scrollHeight
}, "*");

parent.postMessage({
  type: "deeptutor:visualization:prompt",
  text: "Why are these fractions equivalent?"
}, "*");
```

Core native renderers and bundled optional types use the same versioned canvas
envelope. Their trusted validators and native React components live in the
host, while installation state remains per user.

## Inline chat visualizations

Web chat opts into the `show_visualization` tool, which emits the same
versioned visualization envelope as an inline message card and lets the
agent continue its answer. The first inline renderers are Chart.js and
a native slider calculator. The calculator evaluates a constant plus
the sum of each slider value multiplied by its coefficient. Its payload
has numeric inputs and bounds, so all calculation happens locally.

The rich_content renderer adds composable, bounded JSON trees for nonnumeric
summaries and explanations. Its native React components support cards, metric
grids, tables, expandable steps, structured flow diagrams, self-check quizzes
and parameter configurators. The chat system prompt guides visual selection
throughout an answer, and the rich-content-presentation skill supplies detailed
examples on demand. Text properties are content, never a UI program or arbitrary
markup.

Quiz feedback and configuration previews update locally. In chat, an optional
`ask_tutor` flag makes a follow-up button available on these components. The host
uses the learner's current answer or configuration to draft a question in the
composer, preserving existing draft text. Sending the draft is a normal user
action, with the existing turn and tool authorization flow. Use the `ask_user`
tool for an interaction that must pause the active agent turn.
