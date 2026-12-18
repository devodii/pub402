import * as React from "react";
import {
  getPlaygroundState,
  issuePlaygroundToken,
  playgroundApprove,
  playgroundAttack,
  playgroundFollow,
  playgroundReply,
  playgroundSend,
  resetPlayground,
  type PlaygroundState,
  type ResetRequest,
  type SendResult,
} from "@pub402/api";

export interface LogEntry {
  id: number;
  tone: "ok" | "bad" | "err";
  text: string;
  tx?: string;
}

export interface HistoryEntry extends Omit<LogEntry, "id"> {
  id: number;
  ts: string;
  action: string;
  anchor: number;
}

export const explorer = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;

let nextId = 0;

export function usePlayground() {
  const [state, setState] = React.useState<PlaygroundState>();
  const [offline, setOffline] = React.useState(false);
  const [busy, setBusy] = React.useState<string>();
  const [log, setLog] = React.useState<LogEntry[]>([]);
  const [history, setHistory] = React.useState<HistoryEntry[]>([]);

  const note = React.useCallback((entry: Omit<LogEntry, "id">) => {
    const id = nextId++;
    setLog((entries) => [{ id, ...entry }, ...entries].slice(0, 4));
    setTimeout(() => setLog((entries) => entries.filter((candidate) => candidate.id !== id)), 7000);
  }, []);

  const refresh = React.useCallback(async () => {
    const { data } = await getPlaygroundState();
    setOffline(data === undefined);
    if (data) setState(data);
    return data;
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  async function act<Data>(label: string, call: () => Promise<{ data?: Data; error?: unknown }>, describe: (data: Data) => Omit<LogEntry, "id">): Promise<Data | undefined> {
    setBusy(label);
    try {
      const { data, error } = await call();
      let entry: Omit<LogEntry, "id">;
      if (data === undefined) {
        const reason = (error as { error?: string } | undefined)?.error;
        entry = { tone: "err", text: reason ? `Request failed: ${reason}` : "Could not reach the playground. Try again in a moment." };
      } else {
        entry = describe(data);
      }
      note(entry);
      const fresh = await refresh();
      setHistory((entries) => [...entries, { id: nextId++, ts: new Date().toISOString(), action: label, anchor: fresh?.events.length ?? 0, ...entry }].slice(-200));
      return data;
    } finally {
      setBusy(undefined);
    }
  }

  const symbol = state?.token.code ?? "";

  const describeSend = (result: SendResult): Omit<LogEntry, "id"> => {
    switch (result.status) {
      case "delivered_free":
        return { tone: "ok", text: "202 Accepted. Delivered free." };
      case "delivered_paid":
        return { tone: "ok", text: `202 Accepted. Paid ${result.price} ${symbol}.`, tx: result.txHash };
      case "refused_price":
        return { tone: "bad", text: `402 Payment Required. The price is ${result.price} ${symbol}, above your max price, so nothing was paid.` };
      case "failed":
        return { tone: "err", text: result.reason };
    }
  };

  return {
    state,
    offline,
    busy,
    log,
    history,
    refresh,
    send: (as: "bot" | "carol", text: string, maxPrice: string) => act("send", () => playgroundSend({ body: { as, text, max_price: maxPrice } }), describeSend),
    attack: (kind: "replay" | "spoof") =>
      act(kind, () => playgroundAttack({ body: { kind } }), (result) => ({ tone: result.ok ? "ok" : "bad", text: result.detail })),
    follow: () => act("follow", () => playgroundFollow(), (result) => ({ tone: result.ok ? "ok" : "bad", text: result.detail })),
    approve: () => act("approve", () => playgroundApprove(), (result) => ({ tone: result.ok ? "ok" : "bad", text: result.detail })),
    reply: (messageId: string) =>
      act("reply", () => playgroundReply({ body: { message_id: messageId } }), (result) => ({ tone: "ok", text: result.detail, ...(result.tx_hash ? { tx: result.tx_hash } : {}) })),
    issueToken: (code: string, iconUrl: string) =>
      act("issue", () => issuePlaygroundToken({ body: { code, ...(iconUrl ? { icon_url: iconUrl } : {}) } }), (token) => ({ tone: "ok", text: `Issued ${token.code} on Stellar testnet.` })),
    reset: async (body: ResetRequest = {}) => {
      const result = await act("reset", () => resetPlayground({ body }), () => ({ tone: "ok", text: "Fresh inbox. Everyone is back to square one." }));
      if (result) setHistory((entries) => entries.slice(-1).map((entry) => ({ ...entry, anchor: 0 })));
      return result;
    },
  };
}
