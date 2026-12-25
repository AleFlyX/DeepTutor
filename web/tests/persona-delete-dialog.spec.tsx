import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import PersonasSection from "@/components/space/PersonasSection";
import { ensureLanguage, initI18n } from "@/i18n/init";
import { deletePersona, getPersona, listPersonas } from "@/lib/personas-api";

vi.mock("next/navigation", () => ({ usePathname: () => "/space/personas" }));
vi.mock("@/lib/personas-api", () => ({
  createPersona: vi.fn(),
  deletePersona: vi.fn(),
  getPersona: vi.fn(),
  listPersonas: vi.fn(),
  updatePersona: vi.fn(),
}));

const i18n = initI18n("en");
const userPersona = {
  name: "patient-tutor",
  description: "Tutoring behavior",
  source: "user",
  read_only: false,
} as const;
const readOnlyPersona = {
  name: "shared-tutor",
  description: "",
  source: "admin",
  read_only: true,
} as const;

beforeAll(async () => {
  await ensureLanguage("zh");
});

beforeEach(() => {
  vi.mocked(listPersonas).mockReset().mockResolvedValue([userPersona, readOnlyPersona]);
  vi.mocked(deletePersona).mockReset().mockResolvedValue(undefined);
});

afterEach(async () => {
  window.history.replaceState({}, "", "/?dt_workspace=");
  await act(async () => {
    await i18n.changeLanguage("en");
  });
});

async function openDelete() {
  const user = userEvent.setup();
  render(<PersonasSection />);
  const trigger = await screen.findByRole("button", { name: i18n.t("Delete") });
  await user.click(trigger);
  const dialog = await screen.findByRole("alertdialog", {
    name: i18n.t('Delete persona "{{name}}"?', { name: userPersona.name }),
  });
  return { user, trigger, dialog };
}

it("focuses cancel, traps tab, cancels with Escape, and restores the trigger", async () => {
  const { user, trigger, dialog } = await openDelete();
  expect(getPersona).not.toHaveBeenCalled();
  expect(deletePersona).not.toHaveBeenCalled();
  const cancel = within(dialog).getByRole("button", { name: "Cancel" });
  const confirm = within(dialog).getByRole("button", { name: "Delete" });
  const close = within(dialog).getByRole("button", { name: "Close" });
  await waitFor(() => expect(cancel).toHaveFocus());
  fireEvent.mouseDown(dialog.parentElement!);
  expect(dialog).toBeInTheDocument();
  expect(deletePersona).not.toHaveBeenCalled();
  await user.tab();
  expect(confirm).toHaveFocus();
  await user.tab();
  expect(close).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(deletePersona).not.toHaveBeenCalled();
  expect(screen.getByText(userPersona.name)).toBeInTheDocument();
});

it("does not delete on localized cancel and has no delete action for read-only personas", async () => {
  await i18n.changeLanguage("zh");
  const { user, dialog } = await openDelete();
  expect(dialog).toHaveAccessibleName("删除人格「patient-tutor」？");
  expect(within(screen.getByRole("button", { name: `${i18n.t("View persona")}: shared-tutor` })).queryByRole("button", { name: i18n.t("Delete") })).toBeNull();
  await user.click(within(dialog).getByRole("button", { name: i18n.t("Cancel") }));
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(deletePersona).not.toHaveBeenCalled();
});

it("confirms exactly once, blocks dismissal while deleting, and reloads the list on success", async () => {
  let finish!: () => void;
  vi.mocked(deletePersona).mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  vi.mocked(listPersonas).mockResolvedValueOnce([userPersona, readOnlyPersona]).mockResolvedValueOnce([readOnlyPersona]);
  const { user, dialog } = await openDelete();
  const confirm = within(dialog).getByRole("button", { name: "Delete" });
  await user.click(confirm);
  expect(deletePersona).toHaveBeenCalledExactlyOnceWith(userPersona.name);
  expect(dialog).toHaveAttribute("aria-busy", "true");
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "Close" })).toBeDisabled();
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  await user.keyboard("{Escape}");
  expect(dialog).toBeInTheDocument();
  expect(deletePersona).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(listPersonas).toHaveBeenCalledTimes(2);
  expect(listPersonas).toHaveBeenLastCalledWith({ force: true });
  expect(screen.queryByText(userPersona.name)).not.toBeInTheDocument();
  expect(screen.getByText(readOnlyPersona.name)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "New persona" })).toHaveFocus());
});

it("drops an open confirmation if the active workspace changes before confirmation", async () => {
  window.history.replaceState({}, "", "/space/personas?dt_workspace=workspace-a");
  const nextPersona = { ...userPersona, description: "Different workspace" };
  vi.mocked(listPersonas).mockResolvedValueOnce([userPersona]).mockResolvedValueOnce([nextPersona]);
  const { user, dialog } = await openDelete();
  window.history.replaceState({}, "", "/space/personas?dt_workspace=workspace-b");
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  expect(deletePersona).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(await screen.findByText(nextPersona.description)).toBeInTheDocument();
  expect(screen.getByText(userPersona.name)).toBeInTheDocument();
  expect(screen.queryByText(userPersona.description)).not.toBeInTheDocument();
  expect(listPersonas).toHaveBeenCalledTimes(2);
});

it("keeps the failed target and allows explicit retry without losing the persona", async () => {
  vi.mocked(deletePersona).mockRejectedValueOnce(new Error("Deletion failed"));
  vi.mocked(listPersonas).mockResolvedValueOnce([userPersona, readOnlyPersona]).mockResolvedValueOnce([readOnlyPersona]);
  const { user, dialog } = await openDelete();
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Deletion failed");
  expect(screen.getByText(userPersona.name)).toBeInTheDocument();
  expect(listPersonas).toHaveBeenCalledTimes(1);
  expect(within(dialog).getByRole("button", { name: "Delete" })).toBeEnabled();
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(deletePersona).toHaveBeenCalledTimes(2);
  expect(deletePersona).toHaveBeenLastCalledWith(userPersona.name);
  expect(screen.queryByText(userPersona.name)).not.toBeInTheDocument();
});
