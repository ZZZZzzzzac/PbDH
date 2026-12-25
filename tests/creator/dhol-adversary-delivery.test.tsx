// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ResourcePackageLogicalDocument } from "@pbdh/contract-runtime";

import fixture from "../../contracts/conformance/resource-package/1.0.0/valid/minotaur-wrecker.json";
import { CreatorContextMenus } from "../../apps/creator/src/workspace-prototype/creator-context-menus.tsx";
import { DholAdversaryDialog } from "../../apps/creator/src/workspace-prototype/DholAdversaryDialog.tsx";
import {
  buildDholAdversaryPayload,
  collectWorkspaceAdversaries,
  DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY,
  DHOL_BASE_URL,
  isAdversaryResource,
  normalizeDholRoomCode,
  sendDholAdversary,
} from "../../apps/creator/src/workspace-prototype/dhol-adversary-delivery.ts";
import { WorkspaceTree } from "../../apps/creator/src/workspace-prototype/WorkspaceTree.tsx";
import {
  createWorkspace,
  createWorkspaceFolder,
  moveWorkspaceNode,
  type WorkspaceResource,
} from "../../apps/creator/src/workspace-prototype/workspace-model.ts";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function createMixedWorkspace() {
  const doc = structuredClone(fixture) as ResourcePackageLogicalDocument;
  const enemy1 = doc.resources[0]!;
  const enemy2: WorkspaceResource = {
    ...structuredClone(enemy1),
    id: "enemy-2",
    path: "敌人/子目录/阴影潜伏者.json",
    data: { ...(enemy1.data as Record<string, unknown>), 名称: "阴影潜伏者" },
  };
  const item1: WorkspaceResource = {
    ...structuredClone(enemy1),
    id: "item-1",
    path: "敌人/生命药水.json",
    template: { id: "物品", version: "1.0.0" },
    data: { 名称: "生命药水" },
  };
  doc.resources.push(enemy2, item1);
  return {
    workspace: createWorkspace({ document: doc, media: new Map() }),
    enemy1,
    enemy2,
    item1,
  };
}

describe("dhol adversary delivery", () => {
  test("identifies adversary resources and collects folder/workspace adversaries recursively", () => {
    const { workspace, enemy1, enemy2, item1 } = createMixedWorkspace();
    expect(isAdversaryResource(enemy1)).toBe(true);
    expect(isAdversaryResource({ template: { id: "adversary", version: "1.0.0" } })).toBe(true);
    expect(isAdversaryResource(item1)).toBe(false);

    const enemyFolder = workspace.folders.find((folder) => folder.name === "敌人" && folder.parentId === null)!;
    const subFolder = workspace.folders.find((folder) => folder.name === "子目录" && folder.parentId === enemyFolder.id)!;

    expect(collectWorkspaceAdversaries(workspace).map((item) => item.id)).toEqual([enemy1.id, enemy2.id]);
    expect(collectWorkspaceAdversaries(workspace, enemyFolder.id).map((item) => item.id)).toEqual([enemy1.id, enemy2.id]);
    expect(collectWorkspaceAdversaries(workspace, subFolder.id).map((item) => item.id)).toEqual([enemy2.id]);

    const emptyWorkspace = createWorkspaceFolder(workspace, null, "空目录");
    const emptyFolderId = emptyWorkspace.currentFolderId!;
    expect(collectWorkspaceAdversaries(emptyWorkspace, emptyFolderId)).toEqual([]);
  });

  test("builds adversary payload with source metadata and posts to /api/v2/rooms/:code/enemies", async () => {
    const { enemy1 } = createMixedWorkspace();
    const payload = buildDholAdversaryPayload(enemy1);
    expect(payload).toMatchObject({
      名称: "牛头人破坏者",
      source: "pbdh",
      sourceId: enemy1.id,
    });
    expect("source" in (enemy1.data as Record<string, unknown>)).toBe(false);

    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true, action: "created", name: "牛头人破坏者" }));
    vi.stubGlobal("fetch", fetchMock);

    expect(normalizeDholRoomCode("ab-c123")).toBe("ABC123");
    const result = await sendDholAdversary("ab-c123", "idem-1", enemy1);
    expect(result).toEqual({ ok: true, action: "created", name: "牛头人破坏者" });
    expect(DHOL_BASE_URL).toBe("https://screenol.pages.dev");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://screenol.pages.dev/api/v2/rooms/ABC123/enemies",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-1" },
      }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toMatchObject({
      名称: "牛头人破坏者",
      source: "pbdh",
      sourceId: enemy1.id,
    });
  });

  test("maps server errors and network errors into readable Chinese messages", async () => {
    const { enemy1 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ code: "ROOM_NOT_FOUND" }, { status: 404 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendDholAdversary("ABC", "req-0", enemy1)).rejects.toThrow("6 位");
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(sendDholAdversary("ABC123", "req-1", enemy1)).rejects.toThrow("房间不存在");
    await expect(sendDholAdversary("ABC123", "req-2", enemy1)).rejects.toThrow("重试");
  });
});

describe("DholAdversaryDialog", () => {
  function setupDialogEnvironment() {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) { this.open = true; });
    vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (this: HTMLDialogElement) { this.open = false; });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    cleanups.push(async () => { await act(async () => root.unmount()); container.remove(); });
    return { container, root };
  }

  async function typeRoomCode(container: HTMLElement, value: string) {
    const input = container.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  test("sends single adversary and reuses Idempotency-Key on retry", async () => {
    const { container, root } = setupDialogEnvironment();
    const { enemy1 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError("Network failure"))
      .mockResolvedValueOnce(Response.json({ ok: true, action: "updated", name: "牛头人破坏者" }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(
      <DholAdversaryDialog targetKind="resource" targetName="牛头人破坏者" adversaries={[enemy1]} onClose={() => {}} />,
    ));
    await typeRoomCode(container, "abc123");

    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("重试");

    await act(async () => { submit(); });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("已覆盖：牛头人破坏者");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![1].headers["Idempotency-Key"]).toBe(fetchMock.mock.calls[1]![1].headers["Idempotency-Key"]);
    expect(localStorage.getItem(DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY)).toBe("ABC123");
  });

  test("shows folder hint, sends adversaries sequentially, and reports success/failure summary", async () => {
    const { container, root } = setupDialogEnvironment();
    const { enemy1, enemy2 } = createMixedWorkspace();
    const order: string[] = [];
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body));
      order.push(parsed.sourceId);
      if (parsed.sourceId === enemy1.id) {
        return Response.json({ ok: true, action: "created", name: parsed.名称 });
      }
      return Response.json({ code: "INVALID_ENEMY" }, { status: 400 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(
      <DholAdversaryDialog targetKind="folder" targetName="敌人" adversaries={[enemy1, enemy2]} onClose={() => {}} />,
    ));
    expect(container.textContent).toContain("将该文件夹下的所有敌人卡发送过去");

    await typeRoomCode(container, "XYZ789");
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(order).toEqual([enemy1.id, enemy2.id]);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("发送完成：成功 1 张，失败 1 张");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("阴影潜伏者");
  });

  test("shows friendly message and disables send when folder has no adversaries", async () => {
    const { container, root } = setupDialogEnvironment();
    await act(async () => root.render(
      <DholAdversaryDialog targetKind="folder" targetName="空目录" adversaries={[]} onClose={() => {}} />,
    ));
    expect(container.textContent).toContain("将该文件夹下的所有敌人卡发送过去");
    expect(container.textContent).toContain("没有可发送的敌人卡");
    await typeRoomCode(container, "ABC123");
    const submitButton = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submitButton.disabled).toBe(true);
  });
});

describe("creator resource tree menus for DHOL", () => {
  test("shows 发送到匕首港 only for adversary resources and always for workspace/folder menus", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("innerWidth", 800);
    vi.stubGlobal("innerHeight", 600);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 200, height: 180 }));

    const { workspace: baseWorkspace, enemy1, item1 } = createMixedWorkspace();
    const workspace = moveWorkspaceNode(baseWorkspace, { kind: "resource", id: enemy1.id }, baseWorkspace.folders[0]!.id);
    const execute = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    cleanups.push(async () => { await act(async () => root.unmount()); container.remove(); });

    const baseSnapshot = {
      appMode: "gm" as const,
      workspaces: [workspace],
      workspaceSync: new Map(),
      tabletopSync: new Map(),
      tabletopView: "canvas" as const,
      resourceMultiSelect: false,
      selectedWorkspaceResources: [],
      selectedInstanceEditable: false,
      selectedInstanceCount: 0,
    };

    // Single adversary resource -> shows 发送到匕首港
    await act(async () => root.render(
      <CreatorContextMenus
        state={{ kind: "resource", workspaceKey: workspace.key, resourceId: enemy1.id, x: 100, y: 100 }}
        snapshot={baseSnapshot}
        execute={execute}
      />,
    ));
    const enemySendButton = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((btn) => btn.textContent === "发送到匕首港");
    expect(enemySendButton).toBeDefined();
    await act(async () => enemySendButton!.click());
    expect(execute).toHaveBeenCalledWith({
      type: "send-resource-to-dhol",
      workspaceKey: workspace.key,
      resourceId: enemy1.id,
    });

    // Non-adversary resource -> does NOT show 发送到匕首港
    await act(async () => root.render(
      <CreatorContextMenus
        state={{ kind: "resource", workspaceKey: workspace.key, resourceId: item1.id, x: 100, y: 100 }}
        snapshot={baseSnapshot}
        execute={execute}
      />,
    ));
    expect([...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .some((btn) => btn.textContent === "发送到匕首港")).toBe(false);

    // Workspace menu -> shows 发送到匕首港
    await act(async () => root.render(
      <CreatorContextMenus
        state={{ kind: "workspace", workspaceKey: workspace.key, x: 100, y: 100 }}
        snapshot={baseSnapshot}
        execute={execute}
      />,
    ));
    const wsSendButton = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((btn) => btn.textContent === "发送到匕首港");
    expect(wsSendButton).toBeDefined();
    await act(async () => wsSendButton!.click());
    expect(execute).toHaveBeenCalledWith({
      type: "send-workspace-to-dhol",
      workspaceKey: workspace.key,
    });

    // Folder menu in WorkspaceTree -> shows 发送到匕首港
    const onSendFolderToDhol = vi.fn();
    const folder = workspace.folders[0]!;
    await act(async () => root.render(
      <WorkspaceTree
        workspace={workspace}
        activeResourceId=""
        onActivateResource={vi.fn()}
        onPinResource={vi.fn()}
        onSelectFolder={vi.fn()}
        onToggleFolder={vi.fn()}
        onRenameFolder={() => null}
        onMoveNode={() => null}
        onDeleteNode={vi.fn()}
        onResourceContextMenu={vi.fn()}
        onRootContextMenu={vi.fn()}
        onSendFolderToDhol={onSendFolderToDhol}
        resourceTitle={(resource) => resource.id}
        renderResourceIcon={() => null}
      />,
    ));
    const folderRow = container.querySelector(".folder-row")!;
    await act(async () => folderRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 120, clientY: 120 })));
    const folderSendButton = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((btn) => btn.textContent === "发送到匕首港");
    expect(folderSendButton).toBeDefined();
    await act(async () => folderSendButton!.click());
    expect(onSendFolderToDhol).toHaveBeenCalledExactlyOnceWith(folder.id);
  });
});
