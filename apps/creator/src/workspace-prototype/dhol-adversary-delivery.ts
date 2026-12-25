import {
  descendantWorkspaceFolderIds,
  type CreatorWorkspace,
  type WorkspaceResource,
} from "./workspace-core.ts";

export const DHOL_BASE_URL = "https://screenol.pages.dev";
export const DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY = "pbdh:creator:dhol:last-room-code";
const playerRoomCodeStorageKey = "pbdh:player:dhol:last-room-code";
const maxRequestBytes = 544 * 1024;

export function normalizeDholRoomCode(value: string): string {
  return value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function readStoredDholRoomCode(): string {
  try {
    return normalizeDholRoomCode(
      localStorage.getItem(DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY)
        ?? localStorage.getItem(playerRoomCodeStorageKey)
        ?? "",
    ).slice(0, 6);
  } catch {
    return "";
  }
}

export function writeStoredDholRoomCode(code: string): void {
  try {
    localStorage.setItem(DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY, code);
  } catch {
    /* 房间码记忆失败不影响投递。 */
  }
}

export function isAdversaryResource(resource: Pick<WorkspaceResource, "template">): boolean {
  return resource.template.id === "敌人" || resource.template.id === "adversary";
}

export function collectWorkspaceAdversaries(
  workspace: CreatorWorkspace,
  folderId?: string,
): WorkspaceResource[] {
  if (!folderId) {
    return workspace.document.resources.filter(isAdversaryResource);
  }
  const folderIds = new Set([folderId, ...descendantWorkspaceFolderIds(workspace, folderId)]);
  const resourceIdsInFolder = new Set(
    workspace.resourceLocations
      .filter((location) => location.parentId !== null && folderIds.has(location.parentId))
      .map((location) => location.resourceId),
  );
  return workspace.document.resources.filter(
    (resource) => resourceIdsInFolder.has(resource.id) && isAdversaryResource(resource),
  );
}

export function buildDholAdversaryPayload(resource: WorkspaceResource): Record<string, unknown> {
  if (!isAdversaryResource(resource)) {
    throw new Error("只有敌人卡可以发送到匕首港。");
  }
  const data = resource.data && typeof resource.data === "object" && !Array.isArray(resource.data)
    ? structuredClone(resource.data as Record<string, unknown>)
    : {};
  return {
    ...data,
    source: "pbdh",
    sourceId: resource.id,
  };
}

export interface DholAdversarySendResult {
  ok: true;
  action?: "created" | "updated";
  name?: string;
}

function responseError(status: number, code: unknown, fallbackMessage?: string): string {
  switch (code) {
    case "ROOM_NOT_FOUND": return "房间不存在，请检查房间码。";
    case "ROOM_EXPIRED": return "房间已过期，请向主持人获取新房间码。";
    case "INVALID_ENEMY":
    case "INVALID_PAYLOAD":
      return "敌人数据无效，请检查敌人卡字段后重试。";
    case "UNSUPPORTED_SCHEMA": return "敌人数据版本不受支持，请刷新页面后重试。";
    case "PAYLOAD_TOO_LARGE": return "敌人数据过大，请精简内容后重试。";
    case "RATE_LIMITED": return "投递过于频繁，请稍后重试。";
    case "PERSISTENCE_FAILED": return "房间保存失败，请在同一弹窗中重试。";
    case "ORIGIN_NOT_ALLOWED": return "当前 PbDH 地址尚未被匕首港允许。";
    default:
      if (fallbackMessage) return fallbackMessage;
      if (status === 404) return "房间不存在或接口不可用，请检查房间码。";
      return `匕首港拒绝了这次投递（HTTP ${status}）。`;
  }
}

export async function sendDholAdversary(
  roomCode: string,
  requestId: string,
  resource: WorkspaceResource,
  baseUrl = DHOL_BASE_URL,
): Promise<DholAdversarySendResult> {
  const code = normalizeDholRoomCode(roomCode);
  if (code.length !== 6) throw new Error("房间码必须为 6 位英文字母或数字。");
  const payload = buildDholAdversaryPayload(resource);
  const body = JSON.stringify(payload);
  if (new TextEncoder().encode(body).byteLength > maxRequestBytes) {
    throw new Error("敌人数据超过匕首港的 544 KiB 上限。");
  }
  let response: Response;
  try {
    response = await fetch(`${baseUrl.replace(/\/+$/u, "")}/api/v2/rooms/${encodeURIComponent(code)}/enemies`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": requestId,
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("连接匕首港失败或超时，请检查网络后在同一弹窗中重试。");
  }
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    if (response.ok) return { ok: true };
    throw new Error(`匕首港响应异常（HTTP ${response.status}）。`);
  }
  if (!response.ok) {
    const codeValue = result && typeof result === "object" && "code" in result ? result.code : null;
    const messageValue = result && typeof result === "object" && "message" in result && typeof result.message === "string"
      ? result.message
      : result && typeof result === "object" && "error" in result && typeof result.error === "string"
        ? result.error
        : undefined;
    throw new Error(responseError(response.status, codeValue, messageValue));
  }
  if (!result || typeof result !== "object" || ("ok" in result && result.ok === false)) {
    throw new Error("匕首港的成功响应格式无效。");
  }
  const action = "action" in result && (result.action === "created" || result.action === "updated")
    ? result.action
    : undefined;
  const name = "name" in result && typeof result.name === "string" ? result.name : undefined;
  return { ok: true, action, name };
}
