import { randomUUID } from "@pbdh/crypto-runtime";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  DHOL_BASE_URL,
  normalizeDholRoomCode,
  readStoredDholRoomCode,
  sendDholAdversary,
  writeStoredDholRoomCode,
} from "./dhol-adversary-delivery.ts";
import { resourceTitle } from "./resource-preview.tsx";
import type { WorkspaceResource } from "./workspace-model.ts";

export type DholAdversaryDialogProps = {
  targetKind: "resource" | "folder" | "workspace";
  targetName: string;
  adversaries: readonly WorkspaceResource[];
  onClose: () => void;
  baseUrl?: string;
};

type BatchFailure = {
  name: string;
  reason: string;
};

export function DholAdversaryDialog({
  targetKind,
  targetName,
  adversaries,
  onClose,
  baseUrl = DHOL_BASE_URL,
}: DholAdversaryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const retryKeysRef = useRef<Map<string, string>>(new Map());
  const sendingRef = useRef(false);
  const mountedRef = useRef(true);
  const [roomCode, setRoomCode] = useState(readStoredDholRoomCode);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [failures, setFailures] = useState<BatchFailure[]>([]);
  const code = normalizeDholRoomCode(roomCode);
  const normalizedBaseUrl = baseUrl.replace(/\/+$/u, "");
  const isBatch = targetKind !== "resource";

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

  const getRetryKey = (resourceId: string): string => {
    let key = retryKeysRef.current.get(resourceId);
    if (!key) {
      key = randomUUID();
      retryKeysRef.current.set(resourceId, key);
    }
    return key;
  };

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sendingRef.current || code.length !== 6 || adversaries.length === 0) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    setResult(null);
    setFailures([]);
    setProgress(null);

    try {
      if (!isBatch) {
        const adversary = adversaries[0]!;
        const sent = await sendDholAdversary(code, getRetryKey(adversary.id), adversary, baseUrl);
        writeStoredDholRoomCode(code);
        retryKeysRef.current.delete(adversary.id);
        if (mountedRef.current) {
          const displayName = sent.name || resourceTitle(adversary);
          setResult(`${sent.action === "updated" ? "已覆盖" : "已发送"}：${displayName}`);
        }
        return;
      }

      let succeeded = 0;
      const failedItems: BatchFailure[] = [];
      for (let index = 0; index < adversaries.length; index += 1) {
        const adversary = adversaries[index]!;
        const displayName = resourceTitle(adversary);
        if (mountedRef.current) {
          setProgress({ current: index + 1, total: adversaries.length, name: displayName });
        }
        try {
          await sendDholAdversary(code, getRetryKey(adversary.id), adversary, baseUrl);
          retryKeysRef.current.delete(adversary.id);
          succeeded += 1;
        } catch (caught) {
          failedItems.push({
            name: displayName,
            reason: caught instanceof Error ? caught.message : "敌人卡投递失败。",
          });
        }
      }
      if (succeeded > 0) writeStoredDholRoomCode(code);
      if (mountedRef.current) {
        setProgress(null);
        setResult(`发送完成：成功 ${succeeded} 张，失败 ${failedItems.length} 张`);
        setFailures(failedItems);
      }
    } catch (caught) {
      if (mountedRef.current) {
        setError(caught instanceof Error ? caught.message : "敌人卡投递失败。");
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
    ? `当前敌人：${targetName}`
    : `${targetKind === "folder" ? "当前文件夹" : "当前资源包"}：${targetName}（共 ${adversaries.length} 张敌人卡）`;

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
            setRoomCode(normalizeDholRoomCode(event.target.value).slice(0, 6));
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
            {targetKind === "folder" ? "将该文件夹下的所有敌人卡发送过去" : "将该资源包下的所有敌人卡发送过去"}
          </p>
        ) : (
          <p className="dhol-adversary-dialog__hint">同源敌人再次发送会覆盖匕首港中的对应敌人卡。</p>
        )}
        {isBatch && adversaries.length === 0 && (
          <p className="dhol-adversary-dialog__error" role="status">
            当前{targetKind === "folder" ? "文件夹" : "资源包"}下没有可发送的敌人卡。
          </p>
        )}
        {progress && (
          <p className="dhol-adversary-dialog__progress" role="status">
            正在发送（{progress.current}/{progress.total}）：{progress.name}
          </p>
        )}
        {error && <p className="dhol-adversary-dialog__error" role="alert">{error}</p>}
        {result && <p className="dhol-adversary-dialog__success" role="status">{result}</p>}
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
        <button type="submit" className="primary" disabled={sending || code.length !== 6 || adversaries.length === 0}>
          {sending ? "发送中…" : "发送"}
        </button>
      </footer>
    </form>
  </dialog>;
}
