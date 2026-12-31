import {
  descendantWorkspaceFolderIds,
  type CreatorWorkspace,
  type WorkspaceResource,
} from "./workspace-core.ts";

export const DHOL_BASE_URL = "https://screenol.pages.dev";
export const DHOL_ADVERSARY_ROOM_CODE_STORAGE_KEY = "pbdh:creator:dhol:last-room-code";
const playerRoomCodeStorageKey = "pbdh:player:dhol:last-room-code";
const maxRequestBytes = 544 * 1024;
const maxEnvironmentTraits = 32;

export type DholEnvironmentType = "exploration" | "social" | "traversal" | "event";

export interface DholEnvironmentTraitPayload {
  name: string;
  description: string;
}

export interface DholEnvironmentPayload {
  name: string;
  tier: number;
  type: DholEnvironmentType;
  difficulty: string;
  description: string;
  impulses: string;
  potentialAdversaries: string;
  traits: DholEnvironmentTraitPayload[];
}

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

export function isEnvironmentResource(resource: Pick<WorkspaceResource, "template">): boolean {
  return resource.template.id === "环境" || resource.template.id === "environment";
}

export function isDholDeliverableResource(resource: Pick<WorkspaceResource, "template">): boolean {
  return isAdversaryResource(resource) || isEnvironmentResource(resource);
}

function collectWorkspaceResourcesByPredicate(
  workspace: CreatorWorkspace,
  predicate: (resource: WorkspaceResource) => boolean,
  folderId?: string,
): WorkspaceResource[] {
  if (!folderId) {
    return workspace.document.resources.filter(predicate);
  }
  const folderIds = new Set([folderId, ...descendantWorkspaceFolderIds(workspace, folderId)]);
  const resourceIdsInFolder = new Set(
    workspace.resourceLocations
      .filter((location) => location.parentId !== null && folderIds.has(location.parentId))
      .map((location) => location.resourceId),
  );
  return workspace.document.resources.filter(
    (resource) => resourceIdsInFolder.has(resource.id) && predicate(resource),
  );
}

export function collectWorkspaceAdversaries(
  workspace: CreatorWorkspace,
  folderId?: string,
): WorkspaceResource[] {
  return collectWorkspaceResourcesByPredicate(workspace, isAdversaryResource, folderId);
}

export function collectWorkspaceEnvironments(
  workspace: CreatorWorkspace,
  folderId?: string,
): WorkspaceResource[] {
  return collectWorkspaceResourcesByPredicate(workspace, isEnvironmentResource, folderId);
}

export function collectWorkspaceDholResources(
  workspace: CreatorWorkspace,
  folderId?: string,
): { adversaries: WorkspaceResource[]; environments: WorkspaceResource[] } {
  return {
    adversaries: collectWorkspaceAdversaries(workspace, folderId),
    environments: collectWorkspaceEnvironments(workspace, folderId),
  };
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value).trim();
  return "";
}

function readTextOrArray(value: unknown, separator = "、"): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value)) return "";
  const parts: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const cleaned = item.trim();
      if (cleaned) parts.push(cleaned);
      continue;
    }
    const record = asRecord(item);
    if (!record) continue;
    const label = readText(record.名称 ?? record.name ?? record.label ?? record.title);
    if (label) parts.push(label);
  }
  return parts.join(separator);
}

function normalizeEnvironmentTier(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(4, Math.max(1, Math.round(value)));
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 1;
    const matched = /^(?:t|tier\s*|位阶\s*|阶级\s*)?([+-]?\d+)$/iu.exec(trimmed)
      ?? /(\d+)/u.exec(trimmed);
    if (matched) {
      const parsed = Number(matched[1]);
      if (Number.isFinite(parsed)) {
        return Math.min(4, Math.max(1, Math.round(parsed)));
      }
    }
  }
  return 1;
}

const environmentTypeAliases: Record<string, DholEnvironmentType> = {
  exploration: "exploration",
  explore: "exploration",
  探索: "exploration",
  social: "social",
  社交: "social",
  traversal: "traversal",
  traverse: "traversal",
  险境: "traversal",
  穿行: "traversal",
  穿越: "traversal",
  跋涉: "traversal",
  event: "event",
  事件: "event",
};

function matchEnvironmentType(value: unknown): DholEnvironmentType | null {
  const key = readText(value).toLowerCase();
  if (!key || key === "环境" || key === "environment") return null;
  const direct = environmentTypeAliases[key];
  if (direct) return direct;
  if (key.includes("社交") || key.includes("social")) return "social";
  if (key.includes("险境") || key.includes("穿行") || key.includes("穿越") || key.includes("跋涉") || key.includes("traversal")) {
    return "traversal";
  }
  if (key.includes("事件") || key.includes("event")) return "event";
  if (key.includes("探索") || key.includes("exploration")) return "exploration";
  return null;
}

export function normalizeDholEnvironmentType(kindValue: unknown, typeValue?: unknown): DholEnvironmentType {
  return matchEnvironmentType(kindValue) ?? matchEnvironmentType(typeValue) ?? "exploration";
}

function normalizeEnvironmentDifficulty(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(Math.round(value)).slice(0, 24);
  }
  const text = readText(value);
  return (text || "12").slice(0, 24);
}

function normalizeEnvironmentTraits(value: unknown): DholEnvironmentTraitPayload[] {
  if (!Array.isArray(value)) return [];
  const traits: DholEnvironmentTraitPayload[] = [];
  for (const rawItem of value) {
    if (traits.length >= maxEnvironmentTraits) break;
    const item = asRecord(rawItem);
    if (!item) continue;
    const rawName = readText(item.特性名称 ?? item.name ?? item.名称);
    const rawKind = readText(item.特性类型 ?? item.type ?? item.kind ?? item.类型);
    const rawDesc = readText(item.特性描述 ?? item.description ?? item.描述);
    const rawQuestion = readText(item.引导问题 ?? item.question ?? item.questions);
    if (!rawName && !rawDesc && !rawQuestion) continue;

    let name = rawName || "未命名特性";
    if (rawKind && !name.toLowerCase().includes(rawKind.toLowerCase())) {
      name = `${name}（${rawKind}）`;
    }
    const questionText = rawQuestion
      ? (/^引导问题[：:]/u.test(rawQuestion) ? rawQuestion : `引导问题：${rawQuestion}`)
      : "";
    const description = [rawDesc, questionText].filter(Boolean).join("\n\n").slice(0, 2000);
    traits.push({
      name: name.slice(0, 120),
      description,
    });
  }
  return traits;
}

export function buildDholEnvironmentPayload(resource: WorkspaceResource): DholEnvironmentPayload {
  if (!isEnvironmentResource(resource)) {
    throw new Error("只有环境卡可以发送到匕首港。");
  }
  const data = asRecord(resource.data) ?? {};
  const name = (readText(data.名称 ?? data.name) || readText(resource.id) || "未命名环境").slice(0, 60);
  return {
    name,
    tier: normalizeEnvironmentTier(data.位阶 ?? data.阶级 ?? data.tier),
    type: normalizeDholEnvironmentType(data.种类 ?? data.envType, data.type ?? data.类型),
    difficulty: normalizeEnvironmentDifficulty(data.难度 ?? data.difficulty),
    description: readText(data.简介 ?? data.描述 ?? data.description).slice(0, 400),
    impulses: readTextOrArray(data.趋向 ?? data.冲动 ?? data.impulses).slice(0, 400),
    potentialAdversaries: readTextOrArray(
      data.潜在敌人 ?? data.potentialAdversaries ?? data.potential_adversaries,
    ).slice(0, 400),
    traits: normalizeEnvironmentTraits(data.特性 ?? data.traits ?? data.features),
  };
}

export interface DholAdversarySendResult {
  ok: true;
  action?: "created" | "updated";
  name?: string;
}

export interface DholEnvironmentSendResult {
  ok: true;
  action?: "created" | "updated";
  name?: string;
  count: number;
  created?: number;
  updated?: number;
  unconfirmed?: WorkspaceResource[];
}

function responseError(
  status: number,
  code: unknown,
  fallbackMessage?: string,
  kind: "adversary" | "environment" = "adversary",
): string {
  const label = kind === "environment" ? "环境" : "敌人";
  switch (code) {
    case "ROOM_NOT_FOUND": return "房间不存在，请检查房间码。";
    case "ROOM_EXPIRED": return "房间已过期，请向主持人获取新房间码。";
    case "INVALID_ENEMY":
      return "敌人数据无效，请检查敌人卡字段后重试。";
    case "INVALID_ENVIRONMENT":
      return fallbackMessage || "环境数据无效，请检查环境卡字段后重试。";
    case "INVALID_PAYLOAD":
      return `${label}数据无效，请检查${label}卡字段后重试。`;
    case "UNSUPPORTED_SCHEMA": return `${label}数据版本不受支持，请刷新页面后重试。`;
    case "PAYLOAD_TOO_LARGE": return `${label}数据过大，请精简内容后重试。`;
    case "REQUEST_ID_REUSED": return "请求编号冲突，请重新打开弹窗或修改房间码后重试。";
    case "RATE_LIMITED": return "投递过于频繁，请稍后重试。";
    case "PERSISTENCE_FAILED": return "房间保存失败，请在同一弹窗中重试。";
    case "ORIGIN_NOT_ALLOWED": return "当前 PbDH 地址尚未被匕首港允许。";
    default:
      if (fallbackMessage) return fallbackMessage;
      if (status === 404) return "房间不存在或接口不可用，请检查房间码。";
      return `匕首港拒绝了这次投递（HTTP ${status}）。`;
  }
}

async function postDholPayload(
  url: string,
  requestId: string,
  body: string,
  kind: "adversary" | "environment",
): Promise<Record<string, unknown>> {
  const label = kind === "environment" ? "环境" : "敌人";
  if (new TextEncoder().encode(body).byteLength > maxRequestBytes) {
    throw new Error(`${label}数据超过匕首港的 544 KiB 上限。`);
  }
  let response: Response;
  try {
    response = await fetch(url, {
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
    throw new Error(`匕首港响应异常（HTTP ${response.status}）。`);
  }
  if (!response.ok) {
    const codeValue = result && typeof result === "object" && "code" in result ? result.code : null;
    const messageValue = result && typeof result === "object" && "message" in result && typeof result.message === "string"
      ? result.message
      : result && typeof result === "object" && "error" in result && typeof result.error === "string"
        ? result.error
        : undefined;
    throw new Error(responseError(response.status, codeValue, messageValue, kind));
  }
  const receipt = asRecord(result);
  if (!receipt || ("ok" in receipt && receipt.ok !== true)) {
    throw new Error("匕首港的成功响应格式无效。");
  }
  return receipt;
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
  const result = await postDholPayload(
    `${baseUrl.replace(/\/+$/u, "")}/api/v2/rooms/${encodeURIComponent(code)}/enemies`,
    requestId,
    body,
    "adversary",
  );
  const action = result.action === "created" || result.action === "updated"
    ? result.action
    : typeof result.updated === "boolean"
      ? (result.updated ? "updated" : "created")
      : undefined;
  if (!action && result.ok !== true) throw new Error("匕首港的敌人卡响应缺少发送确认。");
  const name = typeof result.name === "string" ? result.name : undefined;
  return { ok: true, action, name };
}

function confirmedEnvironmentCount(
  result: Record<string, unknown>,
  expectedCount: number,
): number {
  const invalid = new Error("匕首港的环境卡响应无效，无法确认发送数量。");
  const items = Array.isArray(result.items) ? result.items : undefined;
  if (result.ok !== true || ("items" in result && !items)) throw invalid;
  for (const item of items ?? []) {
    const entry = asRecord(item);
    if (!entry || entry.ok === false || (!readText(entry.name) && !readText(entry.id))) throw invalid;
  }
  const created = result.created;
  const updated = typeof result.updated === "boolean" ? undefined : result.updated;
  const total = typeof created === "number" && typeof updated === "number" ? created + updated : undefined;
  const singleAction = result.action === "created" || result.action === "updated" || typeof result.updated === "boolean";
  const count = "count" in result ? result.count
    : items?.length ?? total ?? (expectedCount === 1 && singleAction ? 1 : undefined);
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > expectedCount) throw invalid;
  if ((items && items.length !== count) || (total !== undefined && total !== count)) throw invalid;
  for (const n of [created, updated]) {
    if (n !== undefined && (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > count)) throw invalid;
  }
  if (count === 0) throw new Error("匕首港未确认任何环境卡，请重试。");
  return count;
}

function parseEnvironmentSendResult(
  result: Record<string, unknown>,
  expectedCount: number,
): DholEnvironmentSendResult {
  const count = confirmedEnvironmentCount(result, expectedCount);
  const firstItem = Array.isArray(result.items) ? asRecord(result.items[0]) : null;
  const created = typeof result.created === "number" ? result.created : undefined;
  const updatedCount = typeof result.updated === "number" ? result.updated : undefined;
  let action: "created" | "updated" | undefined;
  if (result.action === "created" || result.action === "updated") {
    action = result.action;
  } else if (firstItem && typeof firstItem.updated === "boolean") {
    action = firstItem.updated ? "updated" : "created";
  } else if (typeof result.updated === "boolean") {
    action = result.updated ? "updated" : "created";
  } else if (updatedCount !== undefined) {
    action = updatedCount > 0 && !(created !== undefined && created > 0) ? "updated" : "created";
  }
  const name = typeof result.name === "string"
    ? result.name
    : firstItem && typeof firstItem.name === "string"
      ? firstItem.name
      : undefined;
  return {
    ok: true,
    action,
    name,
    count,
    created,
    updated: updatedCount,
  };
}

export async function sendDholEnvironment(
  roomCode: string,
  requestId: string,
  resource: WorkspaceResource,
  baseUrl = DHOL_BASE_URL,
): Promise<DholEnvironmentSendResult> {
  const code = normalizeDholRoomCode(roomCode);
  if (code.length !== 6) throw new Error("房间码必须为 6 位英文字母或数字。");
  const environment = buildDholEnvironmentPayload(resource);
  const body = JSON.stringify({ schemaVersion: 1, environment });
  const result = await postDholPayload(
    `${baseUrl.replace(/\/+$/u, "")}/api/v2/rooms/${encodeURIComponent(code)}/environments`,
    requestId,
    body,
    "environment",
  );
  return parseEnvironmentSendResult(result, 1);
}

export async function sendDholEnvironments(
  roomCode: string,
  requestId: string,
  resources: readonly WorkspaceResource[],
  baseUrl = DHOL_BASE_URL,
): Promise<DholEnvironmentSendResult> {
  const code = normalizeDholRoomCode(roomCode);
  if (code.length !== 6) throw new Error("房间码必须为 6 位英文字母或数字。");
  if (resources.length === 0) throw new Error("没有可发送的环境卡。");
  const environments = resources.map(buildDholEnvironmentPayload);
  const body = JSON.stringify({ schemaVersion: 1, environments });
  const result = await postDholPayload(
    `${baseUrl.replace(/\/+$/u, "")}/api/v2/rooms/${encodeURIComponent(code)}/environments`,
    requestId,
    body,
    "environment",
  );
  const receipt = parseEnvironmentSendResult(result, environments.length);
  if (receipt.count < environments.length && Array.isArray(result.items)) {
    // 回执没有 PbDH 资源 ID。只有名称能唯一对应时，才能安全地缩小重试范围。
    const names = new Set(environments.map((environment) => environment.name));
    const confirmed = new Set(result.items.map((item) => item.name));
    if (names.size === environments.length && confirmed.size === receipt.count &&
        [...confirmed].every((name) => names.has(name))) {
      receipt.unconfirmed = resources.filter((_, index) => !confirmed.has(environments[index]!.name));
    }
  }
  return receipt;
}
