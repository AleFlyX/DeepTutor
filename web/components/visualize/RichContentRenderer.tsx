"use client";

import {
  defaultGenerativeUILibrary,
  renderGenerativeUI,
  type GenerativeUILibrary,
} from "@assistant-ui/generative-ui/react";
import {
  Activity, BookOpen, ChartNoAxesColumn, Check, ChevronRight, Clock,
  Code2, Database, Gauge, Heart, Layers, Lightbulb, Repeat2,
  ShieldCheck, Target, Users, Wallet,
} from "lucide-react";
import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Mermaid } from "@/components/Mermaid";
import {
  hasValidFlowReferences,
  richContentTones,
  richFlowToMermaid,
} from "@/lib/rich-content-flow";
import "./rich-content.css";

const icons = {
  users: Users,
  repeat: Repeat2,
  target: Target,
  activity: Activity,
  heart: Heart,
  wallet: Wallet,
  gauge: Gauge,
  shield: ShieldCheck,
  book: BookOpen,
  check: Check,
  clock: Clock,
  chart: ChartNoAxesColumn,
  lightbulb: Lightbulb,
  layers: Layers,
  code: Code2,
  database: Database,
} as const;

// Python validates the same contract before publishing a card. These schemas
// also protect replayed and imported messages before they reach the renderer.
const boundedText = (max: number, min = 1) =>
  z.string().refine(
    (value) => {
      const length = Array.from(value).length;
      return length >= min && length <= max;
    },
  );
const label = boundedText(160);
const prose = boundedText(600);
const tone = z.enum(richContentTones);
const emptyProps = z.strictObject({});
const titleProps = z.strictObject({ title: label.optional() });
const headingProps = z.strictObject({ text: label });
const textProps = z.strictObject({ value: prose });
const gridProps = z.strictObject({ columns: z.number().int().min(1).max(4) });
const badgeProps = z.strictObject({ value: label, tone: tone.optional() });
const metricProps = z.strictObject({
  label,
  value: label,
  description: prose.optional(),
  icon: z.enum(Object.keys(icons) as [keyof typeof icons, ...(keyof typeof icons)[]]).optional(),
  tone: tone.optional(),
});
const listProps = z.strictObject({ items: z.array(prose).min(1).max(16) });
const tableProps = z.strictObject({
  columns: z.array(z.strictObject({ label })).min(1).max(6),
  rows: z.array(z.array(boundedText(300, 0)).max(6)).min(1).max(30),
}).refine(({ columns, rows }) => rows.every((row) => row.length === columns.length));
const stepsProps = z.strictObject({
  items: z.array(z.strictObject({ title: label, description: prose })).min(1).max(16),
  expanded: z.number().int().min(0).optional(),
}).refine(({ items, expanded }) => expanded === undefined || expanded < items.length);
const flowId = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,31}$/);
const flowProps = z.strictObject({
  direction: z.enum(["TB", "LR"]),
  nodes: z.array(z.strictObject({
    id: flowId,
    label,
    tone: tone.optional(),
    group: flowId.optional(),
  })).min(1).max(30),
  edges: z.array(z.strictObject({
    source: flowId,
    target: flowId,
    label: label.optional(),
  })).max(50),
  groups: z.array(z.strictObject({
    id: flowId,
    label,
    tone: tone.optional(),
  })).max(12).optional(),
}).refine(hasValidFlowReferences);

function Metric({
  label: title,
  value,
  description,
  icon,
  tone = "neutral",
}: z.infer<typeof metricProps>) {
  const Icon = icon ? icons[icon] : null;
  return (
    <div className="dt-rich-metric" data-tone={tone}>
      {Icon && <Icon className="dt-rich-metric-icon" data-icon={icon} aria-hidden="true" />}
      <div className="dt-rich-metric-label">{title}</div>
      <div className="dt-rich-metric-value">{value}</div>
      {description && <p className="dt-rich-metric-description">{description}</p>}
    </div>
  );
}

function ExpandableSteps({ items, expanded }: z.infer<typeof stepsProps>) {
  const id = useId();
  const [openSteps, setOpenSteps] = useState(() => new Set<number>(
    expanded === undefined ? [] : [expanded],
  ));
  return (
    <ol className="dt-rich-steps">
      {items.map((item, index) => {
        const open = openSteps.has(index);
        const panelId = `${id}-step-${index}`;
        return (
          <li key={index} className="dt-rich-step" data-open={open}>
            <button
              type="button"
              className="dt-rich-step-button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpenSteps((previous) => {
                const next = new Set(previous);
                if (next.has(index)) next.delete(index);
                else next.add(index);
                return next;
              })}
            >
              <span className="dt-rich-step-number" aria-hidden="true">{index + 1}</span>
              <span className="dt-rich-step-title">{item.title}</span>
              <ChevronRight aria-hidden="true" className="dt-rich-step-chevron" />
            </button>
            <div className="dt-rich-step-description" id={panelId} hidden={!open}>
              {item.description}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Flow(flow: z.infer<typeof flowProps>) {
  const chart = useMemo(() => richFlowToMermaid(flow), [flow]);
  return <Mermaid chart={chart} className="dt-rich-flow" />;
}

const base = defaultGenerativeUILibrary;

// Reuse the standalone assistant-ui primitives with a narrower prop schema.
// The custom entries are ordinary React render functions, so no new chat
// runtime, action registry or assistant-ui compiler is required.
const library = {
  Card: { ...base.Card, properties: titleProps },
  Col: { ...base.Col, properties: emptyProps },
  Row: { ...base.Row, properties: emptyProps },
  Header: { ...base.Header, properties: headingProps },
  Text: { ...base.Text, properties: textProps },
  Caption: { ...base.Caption, properties: textProps },
  Divider: { ...base.Divider, properties: emptyProps },
  Table: { ...base.Table, properties: tableProps },
  Grid: {
    description: "Responsive grid of content.",
    properties: gridProps,
    render: ({ columns, children }: z.infer<typeof gridProps> & { children?: ReactNode }) => (
      <div className="dt-rich-grid" style={{ "--dt-grid-columns": columns } as CSSProperties}>
        {children}
      </div>
    ),
  },
  Badge: {
    description: "A short label with semantic tone.",
    properties: badgeProps,
    render: ({ value, tone = "neutral" }: z.infer<typeof badgeProps>) => (
      <span className="dt-rich-badge" data-tone={tone}>{value}</span>
    ),
  },
  Metric: {
    description: "A labeled value, optional icon and explanation.",
    properties: metricProps,
    render: (props: z.infer<typeof metricProps>) => <Metric {...props} />,
  },
  List: {
    description: "A bullet list of short explanations.",
    properties: listProps,
    render: ({ items }: z.infer<typeof listProps>) => (
      <ul className="dt-rich-list">
        {items.map((item, index) => <li key={index}>{item}</li>)}
      </ul>
    ),
  },
  Steps: {
    description: "An ordered list of individually expandable steps.",
    properties: stepsProps,
    render: (props: z.infer<typeof stepsProps>) => <ExpandableSteps {...props} />,
  },
  Flow: {
    description: "A directed diagram with optional groups.",
    properties: flowProps,
    render: (props: z.infer<typeof flowProps>) => <Flow {...props} />,
  },
} satisfies GenerativeUILibrary;

type NodeType = keyof typeof library;
type RichNode = { _type: NodeType; children?: RichNode[] } & Record<string, unknown>;
const containers = new Set<NodeType>(["Card", "Col", "Row", "Grid"]);

function parseRichContent(raw: unknown): RichNode | null {
  let count = 0;
  const visit = (value: unknown, depth: number): RichNode | null => {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      depth > 8 ||
      ++count > 80
    ) return null;
    const { _type, children, ...props } = value as Record<string, unknown>;
    if (typeof _type !== "string" || !Object.hasOwn(library, _type)) return null;
    const type = _type as NodeType;
    // The third-party renderer normalizes and dispatches a more general UI
    // language. Pass only canonical, schema-checked nodes into that boundary.
    const checked = library[type].properties.safeParse(props);
    if (!checked.success) return null;
    if (containers.has(type)) {
      if (!Array.isArray(children) || !children.length || children.length > (type === "Row" ? 8 : 16)) {
        return null;
      }
      const parsedChildren: RichNode[] = [];
      for (const child of children) {
        const parsed = visit(child, depth + 1);
        if (!parsed) return null;
        parsedChildren.push(parsed);
      }
      return { _type: type, ...checked.data, children: parsedChildren };
    }
    if (children !== undefined) return null;
    return { _type: type, ...checked.data };
  };
  const root = visit(raw, 1);
  return root && (root._type === "Card" || root._type === "Col") ? root : null;
}

export default function RichContentRenderer({ payload }: { payload: unknown }) {
  const { t } = useTranslation();
  const parsed = useMemo(() => parseRichContent(payload), [payload]);
  if (!parsed) {
    return <p role="alert" className="text-sm text-[var(--destructive)]">{t("Failed to render rich content")}</p>;
  }
  return <div className="dt-rich-content">{renderGenerativeUI(parsed, library)}</div>;
}
