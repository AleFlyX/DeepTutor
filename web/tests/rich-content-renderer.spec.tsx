import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RichContentRenderer from "@/components/visualize/RichContentRenderer";
import { richFlowToMermaid } from "@/lib/rich-content-flow";
import { initI18n } from "@/i18n/init";

initI18n("en");

vi.mock("@/components/Mermaid", () => ({
  Mermaid: ({ chart }: { chart: string }) => <pre>{chart}</pre>,
}));

describe("declarative rich chat content", () => {
  it("renders basic layout and text from the host component registry", () => {
    render(<RichContentRenderer payload={{
      _type: "Card", title: "Concepts",
      children: [{ _type: "Row", children: [
        { _type: "Col", children: [
          { _type: "Header", text: "Example" },
          { _type: "Text", value: "<b>Literal text</b>" },
          { _type: "Divider" },
          { _type: "Caption", value: "A caption" },
        ] },
        { _type: "Table", columns: [{ label: "Name" }], rows: [["CLI"]] },
      ] }],
    }} />);
    expect(screen.getByRole("heading", { name: "Concepts" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Example" })).toBeVisible();
    expect(screen.getByText("<b>Literal text</b>")).toBeVisible();
    expect(screen.getByRole("separator")).toBeVisible();
    expect(screen.getByText("A caption")).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Name" })).toHaveAttribute("scope", "col");
  });

  it("composes native text, semantic metrics and a table", () => {
    render(<RichContentRenderer payload={{
      _type: "Card",
      children: [
        { _type: "Grid", columns: 2, children: [
          { _type: "Metric", label: "DAU", value: "+30%", tone: "positive", icon: "users" },
          { _type: "Metric", label: "Complaint rate", value: "+25%", tone: "negative" },
        ] },
        { _type: "Table", columns: [{ label: "Metric" }, { label: "Meaning" }], rows: [["Retention", "Repeated use"]] },
        { _type: "List", items: ["Review cohorts", "Check complaints"] },
      ],
    }} />);
    expect(screen.getByText("+30%").closest("[data-tone]")).toHaveAttribute("data-tone", "positive");
    expect(screen.getByText("+25%").closest("[data-tone]")).toHaveAttribute("data-tone", "negative");
    expect(screen.getByRole("table")).toHaveTextContent("Repeated use");
    expect(screen.getByText("Review cohorts")).toBeVisible();
  });

  it("allows learners to expand several ordered steps with local state", async () => {
    render(<RichContentRenderer payload={{
      _type: "Col",
      children: [{
        _type: "Steps",
        items: [
          { title: "First", description: "First detail" },
          { title: "Second", description: "Second detail" },
        ],
        expanded: 1,
      }],
    }} />);
    const first = screen.getByRole("button", { name: "First" });
    const second = screen.getByRole("button", { name: "Second" });
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "true");
    await userEvent.setup().click(first);
    expect(screen.getByText("First detail")).toBeVisible();
    expect(screen.getByText("Second detail")).toBeVisible();
    await userEvent.setup().click(second);
    expect(screen.getByText("Second detail")).not.toBeVisible();
  });

  it("checks a practice answer locally and shows an explanation after checking", async () => {
    render(<RichContentRenderer payload={{ _type: "Card", children: [{
      _type: "Quiz", question: "Which interface accepts commands?",
      options: ["GUI", "CLI"], correct_index: 1, explanation: "CLI accepts terminal commands.",
    }] }} />);
    const user = userEvent.setup();
    const check = screen.getByRole("button", { name: "Check answer" });
    expect(check).toBeDisabled();
    expect(screen.queryByText("CLI accepts terminal commands.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "GUI" }));
    await user.click(check);
    expect(screen.getByRole("status")).toHaveTextContent("Incorrect");
    await user.click(screen.getByRole("radio", { name: "CLI" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.click(check);
    expect(screen.getByRole("status")).toHaveTextContent("Correct");
    expect(screen.getByText("CLI accepts terminal commands.")).toBeVisible();
  });

  it("updates and resets a configuration preview locally", async () => {
    render(<RichContentRenderer payload={{ _type: "Card", children: [{
      _type: "Configurator", title: "Model parameters", fields: [
        { id: "effort", label: "Reasoning", options: ["low", "high"] },
        { id: "mode", label: "Mode", options: ["fast", "accurate"], initial: 1 },
      ],
    }] }} />);
    const user = userEvent.setup();
    const preview = screen.getByLabelText("Preview");
    expect(preview).toHaveTextContent('"effort": "low"');
    expect(preview).toHaveTextContent('"mode": "accurate"');
    await user.selectOptions(screen.getByRole("combobox", { name: "Reasoning" }), "1");
    expect(preview).toHaveTextContent('"effort": "high"');
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(preview).toHaveTextContent('"effort": "low"');
  });

  it("asks the host to draft a follow-up only on explicit learner interaction", async () => {
    const onFollowUp = vi.fn();
    const payload = { _type: "Card", children: [
      { _type: "Configurator", title: "Settings", ask_tutor: true, fields: [
        { id: "effort", label: "Reasoning", options: ["low", "high"] },
      ] },
      { _type: "Quiz", question: "Which interface accepts commands?", options: ["GUI", "CLI"], correct_index: 1, explanation: "CLI accepts commands.", ask_tutor: true },
    ] };
    render(<RichContentRenderer payload={payload} onFollowUp={onFollowUp} />);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole("combobox", { name: "Reasoning" }), "1");
    await user.click(screen.getByRole("radio", { name: "CLI" }));
    expect(onFollowUp).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Ask about this" }));
    expect(onFollowUp).toHaveBeenCalledTimes(1);
    expect(onFollowUp.mock.calls[0][0]).toContain('"effort": "high"');
    await user.click(screen.getByRole("button", { name: "Check answer" }));
    expect(onFollowUp).toHaveBeenCalledTimes(1);
    await user.click(screen.getAllByRole("button", { name: "Ask about this" })[1]);
    expect(onFollowUp).toHaveBeenCalledTimes(2);
    expect(onFollowUp.mock.calls[1][0]).toContain("Your answer: CLI");
  });

  it("keeps follow-up controls unavailable without a chat host", () => {
    render(<RichContentRenderer payload={{ _type: "Card", children: [{
      _type: "Configurator", title: "Settings", ask_tutor: true, fields: [
        { id: "effort", label: "Reasoning", options: ["low", "high"] },
      ],
    }] }} />);
    expect(screen.queryByRole("button", { name: "Ask about this" })).not.toBeInTheDocument();
  });

  it.each([
    { _type: "Card", background: "url(https://example.invalid)", children: [{ _type: "Text", value: "test" }] },
    { _type: "Col", children: [{ _type: "Button", label: "Send" }] },
    { _type: "Col", children: [{ _type: "Text", value: "test", _action: { type: "send" } }] },
    { _type: "Col", children: [{ _type: "Flow", direction: "TB", nodes: [{ id: "one", label: "One" }], edges: [{ source: "one", target: "unknown" }] }] },
    { _type: "Col", children: [{ _type: "Quiz", question: "Question", options: ["A", "B"], correct_index: 2, explanation: "Detail" }] },
    { _type: "Col", children: [{ _type: "Configurator", title: "Settings", fields: [{ id: "mode", label: "Mode", options: ["A", "B"], initial: 2 }] }] },
  ])("rejects unsupported or unsafe saved component data", (payload) => {
    render(<RichContentRenderer payload={payload} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to render rich content");
  });

  it("encodes labels so Mermaid syntax stays generated by the host", () => {
    const chart = richFlowToMermaid({
      direction: "LR",
      nodes: [
        { id: "one", label: 'A"]\n%%{init: "probe"}%%' },
        { id: "two", label: "B" },
      ],
      edges: [{ source: "one", target: "two", label: "A|B" }],
    });
    expect(chart).toContain('node_one["A#34;#93; #37;#37;#123;');
    expect(chart).toContain('node_one -->|"A#124;B"| node_two');
    expect(chart.split("\n")).toHaveLength(4);
    expect(chart).not.toContain("%%{init");
  });
});
