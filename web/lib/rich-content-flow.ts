export const richContentTones = [
  "neutral",
  "positive",
  "negative",
  "warning",
  "info",
] as const;

export type RichContentTone = (typeof richContentTones)[number];

export interface RichContentFlow {
  direction: "TB" | "LR";
  nodes: {
    id: string;
    label: string;
    tone?: RichContentTone;
    group?: string;
  }[];
  edges: { source: string; target: string; label?: string }[];
  groups?: { id: string; label: string; tone?: RichContentTone }[];
}

const FLOW_ID = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

export function hasValidFlowReferences(flow: RichContentFlow): boolean {
  const groups = flow.groups ?? [];
  const groupIds = new Set(groups.map((group) => group.id));
  const nodeIds = new Set(flow.nodes.map((node) => node.id));
  return (
    nodeIds.size === flow.nodes.length &&
    groupIds.size === groups.length &&
    [...groupIds].every((id) => !nodeIds.has(id)) &&
    (flow.direction === "TB" || flow.direction === "LR") &&
    [...flow.nodes, ...groups].every(
      (item) => item.tone === undefined || richContentTones.includes(item.tone),
    ) &&
    [...nodeIds, ...groupIds].every((id) => FLOW_ID.test(id)) &&
    flow.nodes.every((node) => !node.group || groupIds.has(node.group)) &&
    flow.edges.every(
      (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
    )
  );
}

// Labels are data, never Mermaid statements. Encode control punctuation so
// quotes, pipes, directives and tags cannot escape the quoted Mermaid label.
// Ordinary punctuation (such as underscores in code identifiers) stays literal.
function escapeLabel(label: string): string {
  return label
    .replace(/\s+/g, " ")
    .replace(/["\\<>|#%{}\[\]&]/g, (char) => `#${char.codePointAt(0)};`);
}

/** Translate validated graph data into the existing Mermaid renderer's DSL. */
export function richFlowToMermaid(flow: RichContentFlow): string {
  if (!hasValidFlowReferences(flow)) {
    throw new Error("Invalid flow references");
  }
  const lines = [`flowchart ${flow.direction}`];
  const nodeLine = (node: RichContentFlow["nodes"][number]) =>
    `  node_${node.id}["${escapeLabel(node.label)}"]`;

  for (const node of flow.nodes.filter((item) => !item.group)) {
    lines.push(nodeLine(node));
  }
  for (const group of flow.groups ?? []) {
    lines.push(`  subgraph group_${group.id}["${escapeLabel(group.label)}"]`);
    for (const node of flow.nodes.filter((item) => item.group === group.id)) {
      lines.push(`  ${nodeLine(node)}`);
    }
    lines.push("  end");
  }
  for (const edge of flow.edges) {
    const label = edge.label ? `|"${escapeLabel(edge.label)}"|` : "";
    lines.push(`  node_${edge.source} -->${label} node_${edge.target}`);
  }
  for (const node of flow.nodes) {
    if (node.tone && node.tone !== "neutral") {
      lines.push(`  class node_${node.id} dt-rich-${node.tone}`);
    }
  }
  // Group IDs, like node IDs, are generated from validated identifiers.
  for (const group of flow.groups ?? []) {
    if (group.tone && group.tone !== "neutral") {
      lines.push(`  class group_${group.id} dt-rich-${group.tone}`);
    }
  }
  return lines.join("\n");
}
