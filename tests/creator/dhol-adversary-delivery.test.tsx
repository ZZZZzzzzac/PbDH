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
  buildDholEnvironmentPayload,
  collectWorkspaceAdversaries,
  collectWorkspaceDholResources,
  collectWorkspaceEnvironments,
  DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY,
  DHOL_BASE_URL,
  isAdversaryResource,
  isDholDeliverableResource,
  isEnvironmentResource,
  normalizeDholEnvironmentType,
  normalizeDholRoomCode,
  sendDholAdversary,
  sendDholEnvironment,
  sendDholEnvironments,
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
  const env1: WorkspaceResource = {
    ...structuredClone(enemy1),
    id: "env-1",
    path: "敌人/废弃矿井.json",
    template: { id: "环境", version: "1.1.1" },
    data: {
      名称: "废弃矿井",
      类型: "环境",
      原文: "ABANDONED MINE",
      位阶: "2",
      种类: "险境",
      简介: "一条由注定覆灭的采矿队凿入基岩的废弃隧道。",
      趋向: "用致命毒气下毒队伍、轰隆坍塌",
      难度: "13",
      潜在敌人: "暗织蜘蛛、矿工鬼魂",
      特性: [
        {
          特性名称: "摇摇欲坠",
          特性原文: "Impending Collapse",
          特性类型: "反应",
          特性描述: "倒计时（2）。触发时受到 **1d8+3** 点物理伤害。\n• 瓦砾坠落",
          引导问题: "矿区还有哪些不稳的迹象？",
        },
      ],
    },
  };
  const env2: WorkspaceResource = {
    ...structuredClone(enemy1),
    id: "env-2",
    path: "仅环境/子环境/喧闹集市.json",
    template: { id: "环境", version: "1.1.1" },
    data: {
      名称: "喧闹集市",
      类型: "环境",
      位阶: "1",
      种类: "社交",
      简介: "熙熙攘攘的露天市集。",
      趋向: ["抬高价码", "制造混乱"],
      难度: "",
      潜在敌人: ["街头扒手", "城卫兵"],
      特性: [
        {
          特性名称: "拥挤人潮",
          特性类型: "被动",
          特性描述: "追逐目标时需通过敏捷检定。",
          引导问题: "",
        },
      ],
    },
  };
  const item1: WorkspaceResource = {
    ...structuredClone(enemy1),
    id: "item-1",
    path: "敌人/生命药水.json",
    template: { id: "物品", version: "1.0.0" },
    data: { 名称: "生命药水" },
  };
  doc.resources.push(enemy2, env1, env2, item1);
  return {
    workspace: createWorkspace({ document: doc, media: new Map() }),
    enemy1,
    enemy2,
    env1,
    env2,
    item1,
  };
}

describe("dhol adversary and environment delivery", () => {
  test("identifies adversary/environment resources and collects folder/workspace cards recursively", () => {
    const { workspace, enemy1, enemy2, env1, env2, item1 } = createMixedWorkspace();
    expect(isAdversaryResource(enemy1)).toBe(true);
    expect(isAdversaryResource({ template: { id: "adversary", version: "1.0.0" } })).toBe(true);
    expect(isAdversaryResource(env1)).toBe(false);

    expect(isEnvironmentResource(env1)).toBe(true);
    expect(isEnvironmentResource({ template: { id: "environment", version: "1.0.0" } })).toBe(true);
    expect(isEnvironmentResource(enemy1)).toBe(false);
    expect(isEnvironmentResource(item1)).toBe(false);

    expect(isDholDeliverableResource(enemy1)).toBe(true);
    expect(isDholDeliverableResource(env1)).toBe(true);
    expect(isDholDeliverableResource(item1)).toBe(false);

    const enemyFolder = workspace.folders.find((folder) => folder.name === "敌人" && folder.parentId === null)!;
    const subFolder = workspace.folders.find((folder) => folder.name === "子目录" && folder.parentId === enemyFolder.id)!;
    const envOnlyFolder = workspace.folders.find((folder) => folder.name === "仅环境" && folder.parentId === null)!;

    expect(collectWorkspaceAdversaries(workspace).map((item) => item.id)).toEqual([enemy1.id, enemy2.id]);
    expect(collectWorkspaceAdversaries(workspace, enemyFolder.id).map((item) => item.id)).toEqual([enemy1.id, enemy2.id]);
    expect(collectWorkspaceAdversaries(workspace, subFolder.id).map((item) => item.id)).toEqual([enemy2.id]);

    expect(collectWorkspaceEnvironments(workspace).map((item) => item.id)).toEqual([env1.id, env2.id]);
    expect(collectWorkspaceEnvironments(workspace, enemyFolder.id).map((item) => item.id)).toEqual([env1.id]);
    expect(collectWorkspaceEnvironments(workspace, envOnlyFolder.id).map((item) => item.id)).toEqual([env2.id]);
    expect(collectWorkspaceDholResources(workspace, enemyFolder.id)).toEqual({
      adversaries: [enemy1, enemy2],
      environments: [env1],
    });

    const emptyWorkspace = createWorkspaceFolder(workspace, null, "空目录");
    const emptyFolderId = emptyWorkspace.currentFolderId!;
    expect(collectWorkspaceDholResources(emptyWorkspace, emptyFolderId)).toEqual({
      adversaries: [],
      environments: [],
    });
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

  test("maps PbDH environment fields accurately and posts single/batch to /api/v2/rooms/:code/environments", async () => {
    const { enemy1, env1, env2 } = createMixedWorkspace();
    expect(() => buildDholEnvironmentPayload(enemy1)).toThrow("只有环境卡");

    expect(normalizeDholEnvironmentType("探索", "环境")).toBe("exploration");
    expect(normalizeDholEnvironmentType("社交", "环境")).toBe("social");
    expect(normalizeDholEnvironmentType("险境", "环境")).toBe("traversal");
    expect(normalizeDholEnvironmentType("穿行", "环境")).toBe("traversal");
    expect(normalizeDholEnvironmentType("事件", "环境")).toBe("event");
    expect(normalizeDholEnvironmentType("", "social")).toBe("social");
    expect(normalizeDholEnvironmentType("", "环境")).toBe("exploration");

    expect(buildDholEnvironmentPayload(env1)).toEqual({
      name: "废弃矿井",
      tier: 2,
      type: "traversal",
      difficulty: "13",
      description: "一条由注定覆灭的采矿队凿入基岩的废弃隧道。",
      impulses: "用致命毒气下毒队伍、轰隆坍塌",
      potentialAdversaries: "暗织蜘蛛、矿工鬼魂",
      traits: [
        {
          name: "摇摇欲坠（反应）",
          description: "倒计时（2）。触发时受到 **1d8+3** 点物理伤害。\n• 瓦砾坠落\n\n引导问题：矿区还有哪些不稳的迹象？",
        },
      ],
    });

    expect(buildDholEnvironmentPayload(env2)).toEqual({
      name: "喧闹集市",
      tier: 1,
      type: "social",
      difficulty: "12",
      description: "熙熙攘攘的露天市集。",
      impulses: "抬高价码、制造混乱",
      potentialAdversaries: "街头扒手、城卫兵",
      traits: [
        {
          name: "拥挤人潮（被动）",
          description: "追逐目标时需通过敏捷检定。",
        },
      ],
    });

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        ok: true,
        count: 1,
        created: 1,
        updated: 0,
        items: [{ id: "dhol-env-1", name: "废弃矿井", updated: false }],
        id: "dhol-env-1",
        name: "废弃矿井",
      }))
      .mockResolvedValueOnce(Response.json({
        ok: true,
        count: 2,
        created: 1,
        updated: 1,
        items: [
          { id: "dhol-env-1", name: "废弃矿井", updated: true },
          { id: "dhol-env-2", name: "喧闹集市", updated: false },
        ],
      }));
    vi.stubGlobal("fetch", fetchMock);

    const singleResult = await sendDholEnvironment("ab-c123", "env-idem-1", env1, "https://custom.dhol.test/");
    expect(singleResult).toMatchObject({ ok: true, action: "created", name: "废弃矿井", count: 1 });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://custom.dhol.test/api/v2/rooms/ABC123/environments",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "env-idem-1" },
      }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      schemaVersion: 1,
      environment: buildDholEnvironmentPayload(env1),
    });

    const batchResult = await sendDholEnvironments("ABC123", "env-batch-1", [env1, env2]);
    expect(batchResult).toMatchObject({ ok: true, count: 2, created: 1, updated: 1 });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://screenol.pages.dev/api/v2/rooms/ABC123/environments",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "env-batch-1" },
      }),
    );
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      schemaVersion: 1,
      environments: [buildDholEnvironmentPayload(env1), buildDholEnvironmentPayload(env2)],
    });

    await expect(sendDholEnvironments("ABC123", "env-empty", [])).rejects.toThrow("没有可发送的环境卡");
  });

  test("拒绝非 JSON、缺少确认和数量矛盾的成功响应", async () => {
    const { enemy1, env1, env2 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("<html>redirect</html>"))
      .mockResolvedValueOnce(new Response("<html>redirect</html>"))
      .mockResolvedValueOnce(Response.json({ ok: true, count: 0 }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ ok: true, count: 2, items: [{ name: "废弃矿井" }] }))
      .mockResolvedValueOnce(Response.json({ ok: true, count: 2, created: 1, updated: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendDholAdversary("ABC123", "enemy", enemy1)).rejects.toThrow("响应");
    await expect(sendDholEnvironment("ABC123", "html", env1)).rejects.toThrow("响应");
    await expect(sendDholEnvironment("ABC123", "zero", env1)).rejects.toThrow("确认");
    for (const key of ["missing", "items", "totals"]) {
      await expect(sendDholEnvironments("ABC123", key, [env1, env2])).rejects.toThrow("响应");
    }
  });

  test("maps server errors and network errors into readable Chinese messages", async () => {
    const { enemy1, env1 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ code: "ROOM_NOT_FOUND" }, { status: 404 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ code: "INVALID_ENVIRONMENT", error: "房间环境库已达上限（最多 60 条）" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ code: "INVALID_ENVIRONMENT" }, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendDholAdversary("ABC", "req-0", enemy1)).rejects.toThrow("6 位");
    await expect(sendDholEnvironment("ABC", "req-0e", env1)).rejects.toThrow("6 位");
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(sendDholAdversary("ABC123", "req-1", enemy1)).rejects.toThrow("房间不存在");
    await expect(sendDholAdversary("ABC123", "req-2", enemy1)).rejects.toThrow("重试");
    await expect(sendDholEnvironment("ABC123", "req-3", env1)).rejects.toThrow("房间环境库已达上限");
    await expect(sendDholEnvironment("ABC123", "req-4", env1)).rejects.toThrow("环境数据无效");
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

  test("sends single environment card and reuses Idempotency-Key on retry", async () => {
    const { container, root } = setupDialogEnvironment();
    const { env1 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError("Network failure"))
      .mockResolvedValueOnce(Response.json({
        ok: true,
        count: 1,
        created: 0,
        updated: 1,
        items: [{ id: "dhol-env-1", name: "废弃矿井", updated: true }],
        name: "废弃矿井",
      }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(
      <DholAdversaryDialog
        targetKind="resource"
        targetName="废弃矿井"
        adversaries={[]}
        environments={[env1]}
        onClose={() => {}}
      />,
    ));
    expect(container.textContent).toContain("当前环境：废弃矿井");
    expect(container.textContent).toContain("同名环境再次发送会覆盖匕首港中的对应环境卡");
    await typeRoomCode(container, "env123");

    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("重试");

    await act(async () => { submit(); });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("已覆盖：废弃矿井");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://screenol.pages.dev/api/v2/rooms/ENV123/environments");
    expect(fetchMock.mock.calls[0]![1].headers["Idempotency-Key"]).toBe(fetchMock.mock.calls[1]![1].headers["Idempotency-Key"]);
    expect(localStorage.getItem(DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY)).toBe("ENV123");
  });

  test("sends folder with both adversaries and environments to /enemies and /environments", async () => {
    const { container, root } = setupDialogEnvironment();
    const { enemy1, env1, env2 } = createMixedWorkspace();
    const urls: string[] = [];
    const fetchMock = vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
      urls.push(url);
      if (url.endsWith("/enemies")) {
        const parsed = JSON.parse(String(init.body));
        return Response.json({ ok: true, action: "created", name: parsed.名称 });
      }
      const parsed = JSON.parse(String(init.body));
      expect(parsed.schemaVersion).toBe(1);
      expect(parsed.environments).toHaveLength(2);
      return Response.json({ ok: true, count: 2, created: 2, updated: 0 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(
      <DholAdversaryDialog
        targetKind="folder"
        targetName="遭遇目录"
        adversaries={[enemy1]}
        environments={[env1, env2]}
        onClose={() => {}}
      />,
    ));
    expect(container.textContent).toContain("将发送 1 张敌人卡、2 张环境卡");
    expect(container.textContent).toContain("将该文件夹下的所有敌人卡与环境卡发送过去");

    await typeRoomCode(container, "MIX123");
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(urls).toEqual([
      "https://screenol.pages.dev/api/v2/rooms/MIX123/enemies",
      "https://screenol.pages.dev/api/v2/rooms/MIX123/environments",
    ]);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("发送完成：成功发送 1 张敌人卡、2 张环境卡");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  test("sends environment-only folder using only /environments endpoint", async () => {
    const { container, root } = setupDialogEnvironment();
    const { env1, env2 } = createMixedWorkspace();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true, count: 2, created: 2, updated: 0 }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(
      <DholAdversaryDialog
        targetKind="folder"
        targetName="环境目录"
        adversaries={[]}
        environments={[env1, env2]}
        onClose={() => {}}
      />,
    ));
    expect(container.textContent).toContain("将发送 2 张环境卡");

    await typeRoomCode(container, "ENV999");
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://screenol.pages.dev/api/v2/rooms/ENV999/environments");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("发送完成：成功 2 张环境卡");
  });

  test("sends enemy-only folder sequentially using only /enemies and reports partial failure", async () => {
    const { container, root } = setupDialogEnvironment();
    const { enemy1, enemy2 } = createMixedWorkspace();
    const order: string[] = [];
    const fetchMock = vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
      expect(url.endsWith("/enemies")).toBe(true);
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
    expect(container.textContent).toContain("将发送 2 张敌人卡");

    await typeRoomCode(container, "XYZ789");
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(order).toEqual([enemy1.id, enemy2.id]);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("部分发送失败：成功 1 张敌人卡，失败 1 张");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("阴影潜伏者");
  });

  test("reports partial failure in mixed folder when environments fail and reuses batch Idempotency-Key on retry", async () => {
    const { container, root } = setupDialogEnvironment();
    const { enemy1, env1, env2 } = createMixedWorkspace();
    const envKeys: string[] = [];
    let envAttempts = 0;
    const fetchMock = vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
      if (url.endsWith("/enemies")) {
        return Response.json({ ok: true, action: "created", name: "牛头人破坏者" });
      }
      envAttempts += 1;
      envKeys.push((init.headers as Record<string, string>)["Idempotency-Key"]!);
      if (envAttempts === 1) {
        return Response.json({ code: "PERSISTENCE_FAILED" }, { status: 503 });
      }
      return Response.json({ ok: true, count: 2, created: 2, updated: 0 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(
      <DholAdversaryDialog
        targetKind="folder"
        targetName="混合目录"
        adversaries={[enemy1]}
        environments={[env1, env2]}
        onClose={() => {}}
      />,
    ));
    await typeRoomCode(container, "PRT123");

    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("部分发送失败：敌人卡成功 1/1 张，环境卡成功 0/2 张（共失败 2 张）");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("环境卡（2 张）");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("房间保存失败");

    await act(async () => { submit(); });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("发送完成：成功发送 1 张敌人卡、2 张环境卡");
    expect(envKeys).toHaveLength(2);
    expect(envKeys[0]).toBe(envKeys[1]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("只重发失败的敌人卡，换房间后恢复整批发送", async () => {
    const { container, root } = setupDialogEnvironment();
    const { enemy1, enemy2, env1 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockRejectedValueOnce(new TypeError("Network failure"))
      .mockResolvedValueOnce(Response.json({ ok: true, count: 1 }))
      .mockImplementation(async () => Response.json({ ok: true, count: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(
      <DholAdversaryDialog targetKind="workspace" targetName="遭遇" adversaries={[enemy1, enemy2]} environments={[env1]} onClose={() => {}} />,
    ));
    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await typeRoomCode(container, "ABC123");
    await act(async () => { submit(); });
    await act(async () => { submit(); });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[3]![1].body).toBe(fetchMock.mock.calls[1]![1].body);
    expect(fetchMock.mock.calls[3]![1].headers["Idempotency-Key"]).toBe(fetchMock.mock.calls[1]![1].headers["Idempotency-Key"]);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("发送完成：成功发送 2 张敌人卡、1 张环境卡");
    await typeRoomCode(container, "DEF456");
    await act(async () => { submit(); });
    expect(fetchMock.mock.calls.slice(4).map(([url]) => url.split("/rooms/")[1])).toEqual([
      "DEF456/enemies", "DEF456/enemies", "DEF456/environments",
    ]);
  });

  test("环境回执只确认一张时按名称排除成功项，缩小批次后换请求编号", async () => {
    const { container, root } = setupDialogEnvironment();
    const { env1, env2 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: true, count: 1, items: [{ name: "喧闹集市", updated: true }] }))
      .mockResolvedValueOnce(Response.json({ ok: true, count: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(
      <DholAdversaryDialog targetKind="folder" targetName="环境" adversaries={[]} environments={[env1, env2]} onClose={() => {}} />,
    ));
    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await typeRoomCode(container, "ABC123");
    await act(async () => { submit(); });
    expect(container.querySelector('[role="status"]')?.textContent).toContain("环境卡成功 1/2 张");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("废弃矿井");
    await act(async () => { submit(); });
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).environments).toEqual([buildDholEnvironmentPayload(env1)]);
    expect(fetchMock.mock.calls[1]![1].headers["Idempotency-Key"]).not.toBe(fetchMock.mock.calls[0]![1].headers["Idempotency-Key"]);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("发送完成：成功 2 张环境卡");
  });

  test.each([
    { label: "没有卡名", items: undefined, duplicate: false },
    { label: "卡名重复", items: [{ name: "废弃矿井" }], duplicate: true },
  ])("部分环境回执$label 时提示核对，重试敌人卡不会重发环境卡", async ({ items, duplicate }) => {
    const { container, root } = setupDialogEnvironment();
    const { enemy1, env1, env2 } = createMixedWorkspace();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError("Network failure"))
      .mockResolvedValueOnce(Response.json({ ok: true, count: 1, items }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const environments = [env1, duplicate ? { ...env2, data: env1.data } : env2];
    await act(async () => root.render(
      <DholAdversaryDialog targetKind="folder" targetName="混合" adversaries={[enemy1]} environments={environments} onClose={() => {}} />,
    ));
    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await typeRoomCode(container, "ABC123");
    await act(async () => { submit(); });
    await act(async () => { submit(); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("环境卡成功 1/2 张");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("核对");
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    await typeRoomCode(container, "NEW123");
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  });

  test("shows friendly message and disables send when folder has no adversaries or environments", async () => {
    const { container, root } = setupDialogEnvironment();
    await act(async () => root.render(
      <DholAdversaryDialog targetKind="folder" targetName="空目录" adversaries={[]} environments={[]} onClose={() => {}} />,
    ));
    expect(container.textContent).toContain("将该文件夹下的所有敌人卡与环境卡发送过去");
    expect(container.textContent).toContain("没有可发送的敌人卡或环境卡");
    await typeRoomCode(container, "ABC123");
    const submitButton = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submitButton.disabled).toBe(true);
  });
});

describe("creator resource tree menus for DHOL", () => {
  test("shows 发送到匕首港 for adversary and environment resources and always for workspace/folder menus", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("innerWidth", 800);
    vi.stubGlobal("innerHeight", 600);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 200, height: 180 }));

    const { workspace: baseWorkspace, enemy1, env1, item1 } = createMixedWorkspace();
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

    // 单张环境卡显示发送入口。
    await act(async () => root.render(
      <CreatorContextMenus
        state={{ kind: "resource", workspaceKey: workspace.key, resourceId: env1.id, x: 100, y: 100 }}
        snapshot={baseSnapshot}
        execute={execute}
      />,
    ));
    const envSendButton = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((btn) => btn.textContent === "发送到匕首港");
    expect(envSendButton).toBeDefined();
    await act(async () => envSendButton!.click());
    expect(execute).toHaveBeenCalledWith({
      type: "send-resource-to-dhol",
      workspaceKey: workspace.key,
      resourceId: env1.id,
    });

    // 不支持投递的资源隐藏发送入口。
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
