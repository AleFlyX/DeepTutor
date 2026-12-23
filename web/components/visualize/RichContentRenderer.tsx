"use client";

import {
  Activity, BookOpen, ChartNoAxesColumn, Check, ChevronRight, Clock,
  Code2, Database, Gauge, Heart, Layers, Lightbulb, Repeat2,
  ShieldCheck, Target, Users, Wallet,
} from "lucide-react";
import { Fragment, useId, useMemo, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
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
const quizProps = z.strictObject({
  question: prose,
  options: z.array(label).min(2).max(6),
  correct_index: z.number().int().min(0),
  explanation: prose,
  ask_tutor: z.boolean().optional(),
}).refine(({ options, correct_index }) => new Set(options).size === options.length && correct_index < options.length);
const configurationField = z.strictObject({
  id: flowId,
  label,
  options: z.array(label).min(2).max(8),
  initial: z.number().int().min(0).default(0),
}).refine(({ options, initial }) => new Set(options).size === options.length && initial < options.length);
const configuratorProps = z.strictObject({
  title: label,
  fields: z.array(configurationField).min(1).max(8),
  ask_tutor: z.boolean().optional(),
}).refine(({ fields }) => new Set(fields.map((field) => field.id)).size === fields.length);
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

type FollowUp = (text: string) => void;

function Quiz({ question, options, correct_index, explanation, ask_tutor, onFollowUp }: z.infer<typeof quizProps> & { onFollowUp?: FollowUp }) {
  const id = useId();
  const { t } = useTranslation();
  const [selected, setSelected] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const correct = selected === correct_index;
  return (
    <fieldset className="dt-rich-activity dt-rich-quiz">
      <legend>{question}</legend>
      <div className="dt-rich-quiz-options">
        {options.map((option, index) => (
          <label key={index} className="dt-rich-quiz-option" data-selected={selected === index}>
            <input
              type="radio"
              name={id}
              checked={selected === index}
              onChange={() => { setSelected(index); setChecked(false); }}
            />
            <span>{option}</span>
          </label>
        ))}
      </div>
      <button className="dt-rich-activity-button" type="button" disabled={selected === null || checked} onClick={() => setChecked(true)}>
        {t("Check answer")}
      </button>
      {checked && (
        <div role="status" className="dt-rich-quiz-feedback" data-tone={correct ? "positive" : "negative"}>
          <strong>{t(correct ? "Correct" : "Incorrect")}</strong>
          <p>{explanation}</p>
        </div>
      )}
      {ask_tutor && onFollowUp && checked && selected !== null && (
        <button className="dt-rich-activity-button" type="button" onClick={() => onFollowUp(
          `${question}\n${t("Your answer")}: ${options[selected]}\n\n${t("Explain this clearly in your own words")}`,
        )}>
          {t("Ask about this")}
        </button>
      )}
    </fieldset>
  );
}

function Configurator({ title, fields, ask_tutor, onFollowUp }: z.infer<typeof configuratorProps> & { onFollowUp?: FollowUp }) {
  const id = useId();
  const { t } = useTranslation();
  const [selected, setSelected] = useState(() => fields.map((field) => field.initial));
  const configuration = Object.fromEntries(fields.map((field, index) => [field.id, field.options[selected[index]]]));
  return (
    <fieldset className="dt-rich-activity dt-rich-configurator">
      <legend>{title}</legend>
      <div className="dt-rich-config-fields">
        {fields.map((field, index) => (
          <div key={field.id} className="dt-rich-config-field">
            <label htmlFor={`${id}-${field.id}`}>{field.label}</label>
            <select
              id={`${id}-${field.id}`}
              value={selected[index]}
              onChange={(event) => {
                const value = Number(event.target.value);
                setSelected((previous) => previous.map((item, i) => i === index ? value : item));
              }}
            >
              {field.options.map((option, optionIndex) => <option key={optionIndex} value={optionIndex}>{option}</option>)}
            </select>
          </div>
        ))}
      </div>
      <div className="dt-rich-config-preview">
        <span>{t("Preview")}</span>
        <pre aria-label={t("Preview")}>{JSON.stringify(configuration, null, 2)}</pre>
      </div>
      <div className="dt-rich-activity-actions">
        <button className="dt-rich-activity-button" type="button" onClick={() => setSelected(fields.map((field) => field.initial))}>
          {t("Reset")}
        </button>
        {ask_tutor && onFollowUp && (
          <button className="dt-rich-activity-button" type="button" onClick={() => onFollowUp(
            `${title}\n${JSON.stringify(configuration, null, 2)}\n\n${t("Explain this clearly in your own words")}`,
          )}>
            {t("Ask about this")}
          </button>
        )}
      </div>
    </fieldset>
  );
}

// Each registered component validates and renders its own props. Every node is
// checked before React mounts the tree, including imported historical content.
function component<S extends z.ZodType>(
  schema: S,
  render: (props: z.infer<S>, children: ReactNode, onFollowUp?: FollowUp) => ReactElement,
) {
  return (props: unknown, children?: ReactNode, onFollowUp?: FollowUp): ReactElement | null => {
    const parsed = schema.safeParse(props);
    return parsed.success ? render(parsed.data, children, onFollowUp) : null;
  };
}

const library = {
  Card: component(titleProps, ({ title }, children) => (
    <section data-rich-component="card">
      {title && <h3 data-rich-component="card-title">{title}</h3>}
      {children}
    </section>
  )),
  Col: component(emptyProps, (_, children) => <div data-rich-component="col">{children}</div>),
  Row: component(emptyProps, (_, children) => <div data-rich-component="row">{children}</div>),
  Header: component(headingProps, ({ text }) => <h3 data-rich-component="header">{text}</h3>),
  Text: component(textProps, ({ value }) => <p data-rich-component="text">{value}</p>),
  Caption: component(textProps, ({ value }) => <p data-rich-component="caption">{value}</p>),
  Divider: component(emptyProps, () => <hr data-rich-component="divider" />),
  Table: component(tableProps, ({ columns, rows }) => (
    <table data-rich-component="table">
      <thead><tr>{columns.map(({ label }, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => (
        <tr key={index}>{row.map((value, cell) => <td key={cell}>{value}</td>)}</tr>
      ))}</tbody>
    </table>
  )),
  Grid: component(gridProps, ({ columns }, children) => (
    <div className="dt-rich-grid" style={{ "--dt-grid-columns": columns } as CSSProperties}>
      {children}
    </div>
  )),
  Badge: component(badgeProps, ({ value, tone = "neutral" }) => (
    <span className="dt-rich-badge" data-tone={tone}>{value}</span>
  )),
  Metric: component(metricProps, (props) => <Metric {...props} />),
  List: component(listProps, ({ items }) => (
    <ul className="dt-rich-list">
      {items.map((item, index) => <li key={index}>{item}</li>)}
    </ul>
  )),
  Steps: component(stepsProps, (props) => <ExpandableSteps {...props} />),
  Quiz: component(quizProps, (props, _, onFollowUp) => <Quiz {...props} onFollowUp={onFollowUp} />),
  Configurator: component(configuratorProps, (props, _, onFollowUp) => <Configurator {...props} onFollowUp={onFollowUp} />),
  Flow: component(flowProps, (props) => <Flow {...props} />),
};

type NodeType = keyof typeof library;
const containers = new Set<NodeType>(["Card", "Col", "Row", "Grid"]);

function parseRichContent(raw: unknown, onFollowUp?: FollowUp): ReactElement | null {
  let count = 0;
  const visit = (value: unknown, depth: number): ReactElement | null => {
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
    if (depth === 1 && type !== "Card" && type !== "Col") return null;
    if (containers.has(type)) {
      if (!Array.isArray(children) || !children.length || children.length > (type === "Row" ? 8 : 16)) {
        return null;
      }
      const parsedChildren: ReactElement[] = [];
      for (const [index, child] of children.entries()) {
        const parsed = visit(child, depth + 1);
        if (!parsed) return null;
        parsedChildren.push(<Fragment key={index}>{parsed}</Fragment>);
      }
      return library[type](props, parsedChildren, onFollowUp);
    }
    if (children !== undefined) return null;
    return library[type](props, undefined, onFollowUp);
  };
  return visit(raw, 1);
}

export default function RichContentRenderer({ payload, onFollowUp }: { payload: unknown; onFollowUp?: FollowUp }) {
  const { t } = useTranslation();
  const parsed = useMemo(() => parseRichContent(payload, onFollowUp), [payload, onFollowUp]);
  if (!parsed) {
    return <p role="alert" className="text-sm text-[var(--destructive)]">{t("Failed to render rich content")}</p>;
  }
  return <div className="dt-rich-content">{parsed}</div>;
}
