import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import KbLinkedFoldersSection from "@/components/knowledge/KbLinkedFoldersSection";
import type { KnowledgeBase } from "@/lib/knowledge-helpers";
import { updateRecoveryPrincipal } from "@/lib/recovery-principal";

const fixture = vi.hoisted(() => ({
  t: (key: string, values?: Record<string, string | number>) =>
    key.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? `{{${name}}}`)),
  list: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: fixture.t }),
}));

vi.mock("@/features/knowledge/api/folders", () => ({
  listLinkedFolders: fixture.list,
}));

const kb: KnowledgeBase = {
  name: "papers",
  status: "ready",
  statistics: { raw_documents: 1 },
};

const folder = {
  id: "folder-1",
  path: "/notes",
  added_at: "2026-09-09T10:00:00",
  file_count: 0,
  last_sync: null,
};

beforeEach(() => {
  fixture.list.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  window.history.replaceState({}, "", "/?dt_workspace=");
  updateRecoveryPrincipal(null);
  vi.restoreAllMocks();
});

it("loads linked folders with the qualified workspace KB reference", async () => {
  const qualified = "workspace:course-1:kb:papers";
  render(
    <KbLinkedFoldersSection
      kb={{ ...kb, id: qualified }}
      onLinkFolder={vi.fn()}
      onUnlinkFolder={vi.fn()}
      onSyncFolder={vi.fn()}
    />,
  );

  await waitFor(() =>
    expect(fixture.list).toHaveBeenCalledWith(qualified, expect.any(Object)),
  );
});

it("links a folder without automatically starting its first sync", async () => {
  const onLinkFolder = vi.fn().mockResolvedValue(undefined);
  const onUnlinkFolder = vi.fn().mockResolvedValue(undefined);
  const onSyncFolder = vi.fn().mockResolvedValue({
    message: "No new or modified files to sync",
    files: [],
    new_files: 0,
    modified_files: 0,
    file_count: 0,
    task_id: null,
  });
  fixture.list.mockResolvedValueOnce([]).mockResolvedValue([folder]);

  render(
    <KbLinkedFoldersSection
      kb={kb}
      onLinkFolder={onLinkFolder}
      onUnlinkFolder={onUnlinkFolder}
      onSyncFolder={onSyncFolder}
    />,
  );

  const [linkFolderButton] = await screen.findAllByRole("button", {
    name: "Link folder",
  });
  expect(fixture.list).toHaveBeenCalled();
  fireEvent.click(linkFolderButton);
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Folder path"), {
    target: { value: "/notes" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Link folder" }));

  expect(await screen.findByText("/notes")).toBeInTheDocument();
  expect(onLinkFolder).toHaveBeenCalledWith("/notes");
  expect(onSyncFolder).not.toHaveBeenCalled();
  expect(screen.getByText(/Never synced/)).toBeInTheDocument();
});

it("shows the no-change result after a manual sync", async () => {
  fixture.list.mockResolvedValue([folder]);
  const onSyncFolder = vi.fn().mockResolvedValue({
    message: "No new or modified files to sync",
    files: [],
    new_files: 0,
    modified_files: 0,
    file_count: 0,
    task_id: null,
  });

  render(
    <KbLinkedFoldersSection
      kb={kb}
      onLinkFolder={vi.fn()}
      onUnlinkFolder={vi.fn()}
      onSyncFolder={onSyncFolder}
    />,
  );

  await waitFor(() => expect(screen.getByText("/notes")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Sync now" }));

  await waitFor(() =>
    expect(onSyncFolder).toHaveBeenCalledWith("folder-1"),
  );
  expect(
    await screen.findByText("No new or modified files to sync"),
  ).toBeInTheDocument();
});

it("shows queued sync counts for new and modified files", async () => {
  fixture.list.mockResolvedValue([folder]);
  const onSyncFolder = vi.fn().mockResolvedValue({
    message: "Syncing 3 files from linked folder",
    folder_path: "/notes",
    files: ["/notes/a.md", "/notes/b.md", "/notes/c.md"],
    new_files: 2,
    modified_files: 1,
    file_count: 3,
    task_id: "sync-task",
  });

  render(
    <KbLinkedFoldersSection
      kb={kb}
      onLinkFolder={vi.fn()}
      onUnlinkFolder={vi.fn()}
      onSyncFolder={onSyncFolder}
    />,
  );

  await waitFor(() => expect(screen.getByText("/notes")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Sync now" }));

  expect(
    await screen.findByText("Queued 3 files for indexing. 2 new, 1 modified."),
  ).toBeInTheDocument();
});

it("shows a retry action when the linked-folder list fails to load", async () => {
  fixture.list
    .mockRejectedValueOnce(new Error("Folder service unavailable"))
    .mockResolvedValueOnce([]);

  render(
    <KbLinkedFoldersSection
      kb={kb}
      onLinkFolder={vi.fn()}
      onUnlinkFolder={vi.fn()}
      onSyncFolder={vi.fn()}
    />,
  );

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Folder service unavailable",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(
    await screen.findByText(/No linked folders yet/),
  ).toBeInTheDocument();
  expect(fixture.list).toHaveBeenCalledTimes(2);
});

it("validates the link modal and confirms unlinking", async () => {
  fixture.list.mockResolvedValue([folder]);
  const onLinkFolder = vi.fn().mockResolvedValue(undefined);
  const onUnlinkFolder = vi.fn().mockResolvedValue(undefined);
  render(
    <KbLinkedFoldersSection
      kb={kb}
      onLinkFolder={onLinkFolder}
      onUnlinkFolder={onUnlinkFolder}
      onSyncFolder={vi.fn()}
    />,
  );

  await waitFor(() => expect(screen.getByText("/notes")).toBeInTheDocument());
  fireEvent.click(screen.getAllByRole("button", { name: "Link folder" })[0]);
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Link folder" }));
  expect(onLinkFolder).not.toHaveBeenCalled();
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Folder path is required.",
  );

  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  const unlink = screen.getByRole("button", { name: "Unlink /notes" });
  fireEvent.click(unlink);
  const prompt = await screen.findByRole("alertdialog", { name: "Unlink /notes" });
  expect(prompt).toHaveAccessibleDescription(
    "Unlinking stops future syncs. Files already imported remain in this knowledge base.",
  );
  expect(onUnlinkFolder).not.toHaveBeenCalled();
  const cancel = within(prompt).getByRole("button", { name: "Cancel" });
  await waitFor(() => expect(cancel).toHaveFocus());
  fireEvent.keyDown(cancel, { key: "Escape" });
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(unlink).toHaveFocus();
  expect(onUnlinkFolder).not.toHaveBeenCalled();

  fireEvent.click(unlink);
  const confirmPrompt = screen.getByRole("alertdialog");
  fireEvent.mouseDown(confirmPrompt.parentElement!);
  expect(confirmPrompt).toBeInTheDocument();
  fireEvent.click(within(confirmPrompt).getByRole("button", { name: "Unlink folder" }));
  await waitFor(() => expect(onUnlinkFolder).toHaveBeenCalledExactlyOnceWith("folder-1"));
  expect(screen.queryByText("/notes")).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Link folder" })[0]).toHaveFocus());
});

it("keeps linked-folder controls disabled for a read-only knowledge base", async () => {
  fixture.list.mockResolvedValue([folder]);

  render(
    <KbLinkedFoldersSection
      kb={{ ...kb, read_only: true }}
      onLinkFolder={vi.fn()}
      onUnlinkFolder={vi.fn()}
      onSyncFolder={vi.fn()}
    />,
  );

  await waitFor(() => expect(screen.getByText("/notes")).toBeInTheDocument());
  expect(
    screen.getByText(
      "This knowledge base is read-only. Linked folders can be viewed but not changed.",
    ),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Link folder" })[0]).toBeDisabled();
  expect(screen.getByRole("button", { name: "Sync now" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Unlink /notes" })).toBeDisabled();
});


it("locks the unlink dialog and surrounding controls until the mutation finishes", async () => {
  fixture.list.mockResolvedValue([folder]);
  let finish!: () => void;
  const unlink = vi.fn().mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  render(<KbLinkedFoldersSection kb={kb} onLinkFolder={vi.fn()} onUnlinkFolder={unlink} onSyncFolder={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Unlink /notes" }));
  const dialog = screen.getByRole("alertdialog");
  const confirm = within(dialog).getByRole("button", { name: "Unlink folder" });
  fireEvent.click(confirm);
  expect(dialog).toHaveAttribute("aria-busy", "true");
  expect(confirm).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "Close" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Sync now" })).toBeDisabled();
  fireEvent.click(confirm);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(unlink).toHaveBeenCalledTimes(1);
  expect(dialog).toBeInTheDocument();
  await act(async () => finish());
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(screen.queryByText("/notes")).not.toBeInTheDocument();
});

it("retains an unsuccessful unlink and requires another explicit confirmation to retry", async () => {
  fixture.list.mockResolvedValue([folder]);
  const unlink = vi.fn().mockRejectedValueOnce(new Error("Could not unlink")).mockResolvedValueOnce(undefined);
  render(<KbLinkedFoldersSection kb={kb} onLinkFolder={vi.fn()} onUnlinkFolder={unlink} onSyncFolder={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Unlink /notes" }));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Unlink folder" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Could not unlink");
  expect(screen.getByText("/notes")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Unlink folder" })).toBeEnabled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Unlink folder" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(unlink).toHaveBeenCalledTimes(2);
  expect(unlink).toHaveBeenLastCalledWith("folder-1");
});

it.each(["workspace", "account", "knowledge base"] as const)(
  "does not confirm a stale unlink after the %s changes",
  async (boundary) => {
    window.history.replaceState({}, "", "/knowledge?dt_workspace=workspace-a");
    updateRecoveryPrincipal({ enabled: true, authenticated: true, user_id: "user-a" });
    fixture.list.mockResolvedValue([folder]);
    const unlink = vi.fn();
    const props = { kb, onLinkFolder: vi.fn(), onUnlinkFolder: unlink, onSyncFolder: vi.fn() };
    const view = render(<KbLinkedFoldersSection {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Unlink /notes" }));
    const dialog = screen.getByRole("alertdialog");
    if (boundary === "workspace") {
      window.history.replaceState({}, "", "/knowledge?dt_workspace=workspace-b");
    } else if (boundary === "account") {
      updateRecoveryPrincipal({ enabled: true, authenticated: true, user_id: "user-b" });
    } else {
      view.rerender(<KbLinkedFoldersSection {...props} kb={{ ...kb, id: "workspace:b:kb:papers" }} />);
      await waitFor(() => expect(fixture.list).toHaveBeenCalledWith("workspace:b:kb:papers", expect.any(Object)));
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "Unlink folder" }));
    expect(unlink).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  },
);

it("refreshes a stale row before opening unlink in a newly selected workspace", async () => {
  window.history.replaceState({}, "", "/knowledge?dt_workspace=workspace-a");
  fixture.list.mockResolvedValueOnce([folder]).mockResolvedValueOnce([{ ...folder, file_count: 5 }]);
  const unlink = vi.fn();
  render(<KbLinkedFoldersSection kb={kb} onLinkFolder={vi.fn()} onUnlinkFolder={unlink} onSyncFolder={vi.fn()} />);
  const row = await screen.findByRole("button", { name: "Unlink /notes" });
  window.history.replaceState({}, "", "/knowledge?dt_workspace=workspace-b");
  fireEvent.click(row);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(unlink).not.toHaveBeenCalled();
  expect(await screen.findByText("5 tracked files")).toBeInTheDocument();
  expect(fixture.list).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Unlink /notes" }));
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  expect(unlink).not.toHaveBeenCalled();
});

it("does not retag a late folder list response from another KB with the current identity", async () => {
  let finish!: (value: typeof folder[]) => void;
  const stale = new Promise<typeof folder[]>(resolve => { finish = resolve; });
  const newFolder = { ...folder, path: "/new-kb" };
  fixture.list.mockReturnValueOnce(stale).mockResolvedValue([newFolder]);
  const unlink = vi.fn();
  const props = { kb, onLinkFolder: vi.fn(), onUnlinkFolder: unlink, onSyncFolder: vi.fn() };
  const view = render(<KbLinkedFoldersSection {...props} />);
  await waitFor(() => expect(fixture.list).toHaveBeenCalledTimes(1));
  view.rerender(<KbLinkedFoldersSection {...props} kb={{ ...kb, id: "workspace:other:kb:papers" }} />);
  await screen.findByText("/new-kb");
  await act(async () => finish([folder]));
  fireEvent.click(await screen.findByRole("button", { name: "Unlink /notes" }));
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(unlink).not.toHaveBeenCalled();
  expect(await screen.findByText("/new-kb")).toBeInTheDocument();
});

it("disables confirmation if the KB becomes read-only while the dialog is open", async () => {
  fixture.list.mockResolvedValue([folder]);
  const unlink = vi.fn();
  const props = { kb, onLinkFolder: vi.fn(), onUnlinkFolder: unlink, onSyncFolder: vi.fn() };
  const view = render(<KbLinkedFoldersSection {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Unlink /notes" }));
  view.rerender(<KbLinkedFoldersSection {...props} kb={{ ...kb, read_only: true }} />);
  const confirm = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Unlink folder" });
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(unlink).not.toHaveBeenCalled();
});

it("does not allow confirmation if a sync starts while the dialog is open", async () => {
  fixture.list.mockResolvedValue([folder]);
  const unlink = vi.fn();
  const props = { kb, onLinkFolder: vi.fn(), onUnlinkFolder: unlink, onSyncFolder: vi.fn() };
  const view = render(<KbLinkedFoldersSection {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Unlink /notes" }));
  view.rerender(<KbLinkedFoldersSection {...props} task={{
    taskId: "sync-in-flight",
    kind: "sync",
    label: "Sync linked folder",
    logs: [],
    executing: true,
    error: null,
  }} />);
  const dialog = screen.getByRole("alertdialog");
  const confirm = within(dialog).getByRole("button", { name: "Unlink folder" });
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(unlink).not.toHaveBeenCalled();
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeEnabled();
});

it("does not remove a visible folder when the original workspace unlink settles after a switch", async () => {
  window.history.replaceState({}, "", "/knowledge?dt_workspace=workspace-a");
  fixture.list.mockResolvedValue([folder]);
  let finish!: () => void;
  const unlink = vi.fn().mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  render(<KbLinkedFoldersSection kb={kb} onLinkFolder={vi.fn()} onUnlinkFolder={unlink} onSyncFolder={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Unlink /notes" }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Unlink folder" }));
  expect(unlink).toHaveBeenCalledExactlyOnceWith("folder-1");
  window.history.replaceState({}, "", "/knowledge?dt_workspace=workspace-b");
  await act(async () => finish());
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(screen.getByText("/notes")).toBeInTheDocument();
});
