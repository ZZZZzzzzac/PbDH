import { randomUUID } from "@pbdh/crypto-runtime";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  DHOL_BASE_URL,
  normalizeDholRoomCode,
  readStoredDholRoomCode,
  sendDholAdversary,
  sendDholEnvironment,
  sendDholEnvironments,
  writeStoredDholRoomCode,
} from "./dhol-adversary-delivery.ts";
import { resourceTitle } from "./resource-preview.tsx";
import type { WorkspaceResource } from "./workspace-model.ts";

export type DholAdversaryDialogProps = {
  targetKind: "resource" | "folder" | "workspace";
  targetName: string;
  adversaries: readonly WorkspaceResource[];
  environments?: readonly WorkspaceResource[];
  onClose: () => void;
  baseUrl?: string;
};

type BatchFailure = {
  name: string;
  reason: string;
};

type BatchRetry = {
  adversaries: WorkspaceResource[];
  environments: readonly WorkspaceResource[];
  unidentifiedCount: number;
};

type ResultTone = "success" | "partial" | "error";

function formatBatchCountLabel(adversaryCount: number, environmentCount: number): string {
  const parts: string[] = [];
  if (adversaryCount > 0) parts.push(`${adversaryCount} 张敌人卡`);
  if (environmentCount > 0) parts.push(`${environmentCount} 张环境卡`);
  return parts.length > 0 ? `将发送 ${parts.join("、")}` : "无可发送的敌人卡或环境卡";
}

function formatBatchSummary(
  adversaryCount: number,
  adversarySucceeded: number,
  environmentCount: number,
  environmentSucceeded: number,
): { text: string; tone: ResultTone } {
  const adversaryFailed = adversaryCount - adversarySucceeded;
  const environmentFailed = environmentCount - environmentSucceeded;
  const totalSucceeded = adversarySucceeded + environmentSucceeded;
  const totalFailed = adversaryFailed + environmentFailed;

  if (totalFailed === 0) {
    if (adversaryCount > 0 && environmentCount > 0) {
      return {
        text: `发送完成：成功发送 ${adversarySucceeded} 张敌人卡、${environmentSucceeded} 张环境卡`,
        tone: "success",
      };
    }
    if (adversaryCount > 0) {
      return { text: `发送完成：成功 ${adversarySucceeded} 张敌人卡`, tone: "success" };
    }
    return { text: `发送完成：成功 ${environmentSucceeded} 张环境卡`, tone: "success" };
  }

  if (totalSucceeded > 0) {
    if (adversaryCount === 0) {
      return {
        text: `部分发送失败：环境卡成功 ${environmentSucceeded}/${environmentCount} 张（共失败 ${environmentFailed} 张）`,
        tone: "partial",
      };
    }
    if (adversaryCount > 0 && environmentCount > 0) {
      return {
        text: `部分发送失败：敌人卡成功 ${adversarySucceeded}/${adversaryCount} 张，环境卡成功 ${environmentSucceeded}/${environmentCount} 张（共失败 ${totalFailed} 张）`,
        tone: "partial",
      };
    }
    return {
      text: `部分发送失败：成功 ${adversarySucceeded} 张敌人卡，失败 ${adversaryFailed} 张`,
      tone: "partial",
    };
  }

  if (adversaryCount > 0 && environmentCount > 0) {
    return {
      text: `发送失败：共 ${totalFailed} 张（${adversaryCount} 张敌人卡、${environmentCount} 张环境卡）未能发送`,
      tone: "error",
    };
  }
  if (adversaryCount > 0) {
    return { text: `发送失败：共 ${adversaryFailed} 张敌人卡未能发送`, tone: "error" };
  }
  return { text: `发送失败：共 ${environmentFailed} 张环境卡未能发送`, tone: "error" };
}

export function DholAdversaryDialog({
  targetKind,
  targetName,
  adversaries,
  environments = [],
  onClose,
  baseUrl = DHOL_BASE_URL,
}: DholAdversaryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const retryKeysRef = useRef<Map<string, string>>(new Map());
  const sendingRef = useRef(false);
  const mountedRef = useRef(true);
  const [roomCode, setRoomCode] = useState(readStoredDholRoomCode);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ text: string; tone: ResultTone } | null>(null);
  const [failures, setFailures] = useState<BatchFailure[]>([]);
  const [retryBatch, setRetryBatch] = useState<BatchRetry | null>(null);
  const code = normalizeDholRoomCode(roomCode);
  const normalizedBaseUrl = baseUrl.replace(/\/+$/u, "");
  const isBatch = targetKind !== "resource";
  const singleEnvironment = !isBatch ? environments[0] : undefined;
  const singleAdversary = !isBatch && !singleEnvironment ? adversaries[0] : undefined;
  const isSingleEnvironment = Boolean(singleEnvironment);
  const totalCount = adversaries.length + environments.length;
  const pendingAdversaries = retryBatch?.adversaries ?? adversaries;
  const pendingEnvironments = retryBatch?.environments ?? environments;
  const canSend = code.length === 6 && pendingAdversaries.length + pendingEnvironments.length > 0;
  const containerLabel = targetKind === "folder" ? "文件夹" : "资源包";

  useEffect(() => {
    mountedRef.current = true;
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === "function" && !dialog.open) {
      dialog.showModal();
    }
    return () => {
      mountedRef.current = false;
      if (dialog && typeof dialog.close === "function" && dialog.open) {
        dialog.close();
      }
    };
  }, []);

  const getRetryKey = (keyId: string): string => {
    let key = retryKeysRef.current.get(keyId);
    if (!key) {
      key = randomUUID();
      retryKeysRef.current.set(keyId, key);
    }
    return key;
  };

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sendingRef.current || !canSend) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    setResult(null);
    setFailures([]);
    setProgress(null);

    try {
      if (!isBatch) {
        if (singleEnvironment) {
          const retryId = `environment:${singleEnvironment.id}`;
          const sent = await sendDholEnvironment(code, getRetryKey(retryId), singleEnvironment, baseUrl);
          writeStoredDholRoomCode(code);
          retryKeysRef.current.delete(retryId);
          if (mountedRef.current) {
            const displayName = sent.name || resourceTitle(singleEnvironment);
            setResult({
              text: `${sent.action === "updated" ? "已覆盖" : "已发送"}：${displayName}`,
              tone: "success",
            });
          }
          return;
        }
        if (singleAdversary) {
          const retryId = `adversary:${singleAdversary.id}`;
          const sent = await sendDholAdversary(code, getRetryKey(retryId), singleAdversary, baseUrl);
          writeStoredDholRoomCode(code);
          retryKeysRef.current.delete(retryId);
          if (mountedRef.current) {
            const displayName = sent.name || resourceTitle(singleAdversary);
            setResult({
              text: `${sent.action === "updated" ? "已覆盖" : "已发送"}：${displayName}`,
              tone: "success",
            });
          }
        }
        return;
      }

      const retry: BatchRetry = {
        adversaries: [],
        environments: [],
        unidentifiedCount: retryBatch?.unidentifiedCount ?? 0,
      };
      const failedItems: BatchFailure[] = [];

      for (let index = 0; index < pendingAdversaries.length; index += 1) {
        const adversary = pendingAdversaries[index]!;
        const displayName = resourceTitle(adversary);
        const retryId = `adversary:${adversary.id}`;
        if (mountedRef.current) {
          setProgress(`正在发送敌人卡（${index + 1}/${pendingAdversaries.length}）：${displayName}`);
        }
        try {
          await sendDholAdversary(code, getRetryKey(retryId), adversary, baseUrl);
          retryKeysRef.current.delete(retryId);
        } catch (caught) {
          retry.adversaries.push(adversary);
          failedItems.push({
            name: displayName,
            reason: caught instanceof Error ? caught.message : "敌人卡投递失败。",
          });
        }
      }

      if (pendingEnvironments.length > 0) {
        const retryId = "environments-batch";
        if (mountedRef.current) {
          setProgress(`正在发送环境卡（共 ${pendingEnvironments.length} 张）…`);
        }
        try {
          const sent = await sendDholEnvironments(code, getRetryKey(retryId), pendingEnvironments, baseUrl);
          retryKeysRef.current.delete(retryId);
          if (sent.unconfirmed) {
            retry.environments = sent.unconfirmed;
            for (const resource of sent.unconfirmed) {
              failedItems.push({ name: resourceTitle(resource), reason: "匕首港未确认收到该环境卡。" });
            }
          } else {
            retry.unidentifiedCount = pendingEnvironments.length - sent.count;
          }
        } catch (caught) {
          retry.environments = pendingEnvironments;
          failedItems.push({
            name: pendingEnvironments.length === 1
              ? resourceTitle(pendingEnvironments[0]!)
              : `环境卡（${pendingEnvironments.length} 张）`,
            reason: caught instanceof Error ? caught.message : "环境卡投递失败。",
          });
        }
      }

      if (retry.unidentifiedCount > 0) {
        failedItems.push({
          name: `环境卡（${retry.unidentifiedCount} 张）`,
          reason: "回执无法确定哪些环境卡未送达，请在房间核对后单独发送。",
        });
      }
      const adversarySucceeded = adversaries.length - retry.adversaries.length;
      const environmentSucceeded = environments.length - retry.environments.length - retry.unidentifiedCount;
      if (adversarySucceeded + environmentSucceeded > 0) writeStoredDholRoomCode(code);
      if (mountedRef.current) {
        setRetryBatch(failedItems.length ? retry : null);
        setProgress(null);
        setResult(formatBatchSummary(
          adversaries.length,
          adversarySucceeded,
          environments.length,
          environmentSucceeded,
        ));
        setFailures(failedItems);
      }
    } catch (caught) {
      if (mountedRef.current) {
        setError(caught instanceof Error ? caught.message : (isSingleEnvironment ? "环境卡投递失败。" : "敌人卡投递失败。"));
      }
    } finally {
      sendingRef.current = false;
      if (mountedRef.current) {
        setSending(false);
        setProgress(null);
      }
    }
  };

  const subtitle = targetKind === "resource"
    ? `${isSingleEnvironment ? "当前环境" : "当前敌人"}：${targetName}`
    : `当前${containerLabel}：${targetName}（${formatBatchCountLabel(pendingAdversaries.length, pendingEnvironments.length)}）`;

  const resultClassName = result?.tone === "error"
    ? "dhol-adversary-dialog__error"
    : result?.tone === "partial"
      ? "dhol-adversary-dialog__partial"
      : "dhol-adversary-dialog__success";

  return <dialog
    ref={dialogRef}
    className="dhol-adversary-dialog"
    aria-labelledby="dhol-adversary-title"
    onCancel={(event) => {
      event.preventDefault();
      if (!sending) onClose();
    }}
  >
    <form onSubmit={(event) => void send(event)}>
      <header className="dhol-adversary-dialog__header">
        <h2 id="dhol-adversary-title">发送到匕首港</h2>
        <p>{subtitle}</p>
      </header>
      <div className="dhol-adversary-dialog__body">
        <label htmlFor="dhol-adversary-room-code">房间码</label>
        <input
          id="dhol-adversary-room-code"
          value={roomCode}
          onChange={(event) => {
            const nextCode = normalizeDholRoomCode(event.target.value).slice(0, 6);
            setRoomCode(nextCode);
            if (nextCode === code) return;
            setRetryBatch(null);
            retryKeysRef.current.clear();
            setError(null);
            setResult(null);
            setFailures([]);
          }}
          maxLength={6}
          placeholder="例如 ABC123"
          autoComplete="off"
          autoFocus
          disabled={sending}
        />
        {isBatch ? (
          <p className="dhol-adversary-dialog__hint">
            {retryBatch
              ? "已确认送达的卡片不会再次发送。"
              : `将该${containerLabel}下的所有敌人卡与环境卡发送过去`}
          </p>
        ) : (
          <p className="dhol-adversary-dialog__hint">
            {isSingleEnvironment
              ? "同名环境再次发送会覆盖匕首港中的对应环境卡。"
              : "同源敌人再次发送会覆盖匕首港中的对应敌人卡。"}
          </p>
        )}
        {isBatch && totalCount === 0 && (
          <p className="dhol-adversary-dialog__error" role="status">
            当前{containerLabel}下没有可发送的敌人卡或环境卡。
          </p>
        )}
        {progress && (
          <p className="dhol-adversary-dialog__progress" role="status">
            {progress}
          </p>
        )}
        {error && <p className="dhol-adversary-dialog__error" role="alert">{error}</p>}
        {result && <p className={resultClassName} role="status">{result.text}</p>}
        {failures.length > 0 && (
          <ul className="dhol-adversary-dialog__failures" role="alert">
            {failures.map((item, index) => (
              <li key={`${item.name}:${index}`}>{item.name}：{item.reason}</li>
            ))}
          </ul>
        )}
      </div>
      <footer className="dhol-adversary-dialog__actions">
        <a
          className="dhol-adversary-dialog__open-panel"
          href={code.length === 6 ? `${normalizedBaseUrl}/?room=${encodeURIComponent(code)}` : `${normalizedBaseUrl}/`}
          target="_blank"
          rel="noopener noreferrer"
          title={code.length === 6 ? `在新标签页打开匕首港房间 ${code}` : "在新标签页打开匕首港"}
        >{code.length === 6 ? "打开此房间 ↗" : "打开匕首港 ↗"}</a>
        <button type="button" onClick={onClose} disabled={sending}>关闭</button>
        <button type="submit" className="primary" disabled={sending || !canSend}>
          {sending ? "发送中…" : retryBatch ? "重试失败项" : "发送"}
        </button>
      </footer>
    </form>
  </dialog>;
}
