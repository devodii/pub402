import "@fontsource-variable/jetbrains-mono";
import * as Lucide from "lucide-react";
import * as React from "react";
import type { InboxEvent } from "@pub402/api";
import { cx } from "../ui";
import { explorer, type HistoryEntry } from "./usePlayground";

const HEIGHT_KEY = "pub402:terminal-height";
const MIN_HEIGHT = 150;

type Tone = "ok" | "money" | "warn" | "bad" | "refund" | "dim";
type Group = "money" | "problem" | "other";

export interface TerminalLine {
  key: string;
  time: string;
  tag: string;
  tone: Tone;
  who: string;
  detail: string;
  tx?: string;
  group: Group;
  raw: unknown;
}

const EVENT_TAGS: Record<InboxEvent["type"], { label: string; tone: Tone; group: Group }> = {
  accepted_free: { label: "FREE", tone: "ok", group: "other" },
  accepted_paid: { label: "PAID", tone: "money", group: "money" },
  challenged: { label: "402", tone: "warn", group: "money" },
  rejected: { label: "REJECT", tone: "bad", group: "problem" },
  follow_requested: { label: "FOLLOW", tone: "dim", group: "other" },
  follow_approved: { label: "APPROVE", tone: "ok", group: "other" },
  replied: { label: "REPLY", tone: "dim", group: "other" },
  refunded: { label: "REFUND", tone: "refund", group: "money" },
  refund_skipped: { label: "SKIPPED", tone: "bad", group: "problem" },
  ignored: { label: "IGNORED", tone: "dim", group: "problem" },
};

const HISTORY_TONES: Record<HistoryEntry["tone"], Tone> = { ok: "dim", bad: "warn", err: "bad" };

export function toLines(events: InboxEvent[], history: HistoryEntry[]): TerminalLine[] {
  const fromHistory = (anchor: number): TerminalLine[] =>
    history
      .filter((entry) => Math.min(entry.anchor, events.length) === anchor)
      .map((entry) => ({
        key: `h${entry.id}`,
        time: entry.ts.slice(11, 19),
        tag: entry.action.toUpperCase(),
        tone: HISTORY_TONES[entry.tone],
        who: "client",
        detail: entry.text,
        ...(entry.tx ? { tx: entry.tx } : {}),
        group: entry.tone === "err" ? ("problem" as const) : entry.tx ? ("money" as const) : ("other" as const),
        raw: entry,
      }));

  const lines: TerminalLine[] = fromHistory(0);
  events.forEach((event, index) => {
    const tag = EVENT_TAGS[event.type];
    lines.push({
      key: `e${event.ts}-${index}`,
      time: event.ts.slice(11, 19),
      tag: tag.label,
      tone: tag.tone,
      who: event.handle,
      detail: [event.price && `${event.price} ${event.asset ?? ""}`.trim(), event.reason, event.message_id].filter(Boolean).join("  "),
      ...(event.tx_hash ? { tx: event.tx_hash } : {}),
      group: tag.group,
      raw: event,
    });
    lines.push(...fromHistory(index + 1));
  });
  return lines;
}

type Filter = "all" | Group;
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "money", label: "Money" },
  { id: "problem", label: "Problems" },
];

export function Terminal({ open, lines, onClose }: { open: boolean; lines: TerminalLine[]; onClose: () => void }) {
  const [height, setHeight] = React.useState(() => Number(localStorage.getItem(HEIGHT_KEY)) || (window.innerWidth < 700 ? 240 : 300));
  const [filter, setFilter] = React.useState<Filter>("all");
  const [expanded, setExpanded] = React.useState<string>();
  const [follow, setFollow] = React.useState(true);
  const [clearedAt, setClearedAt] = React.useState(0);
  const [copied, setCopied] = React.useState(false);
  const body = React.useRef<HTMLDivElement>(null);

  const maxHeight = () => Math.round(window.innerHeight * 0.85);
  const clamp = (value: number) => Math.min(maxHeight(), Math.max(MIN_HEIGHT, value));

  React.useEffect(() => {
    document.documentElement.style.setProperty("--terminal-h", open ? `${height}px` : "0px");
    localStorage.setItem(HEIGHT_KEY, String(height));
  }, [open, height]);

  React.useEffect(() => {
    if (lines.length < clearedAt) setClearedAt(0);
  }, [lines.length, clearedAt]);

  const visible = lines.slice(clearedAt).filter((line) => filter === "all" || line.group === filter);

  React.useEffect(() => {
    if (open && follow && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [open, follow, visible.length, height]);

  const copy = async () => {
    await navigator.clipboard.writeText(visible.map((line) => `${line.time} ${line.tag.padEnd(8)} ${line.who} ${line.detail}${line.tx ? ` tx ${line.tx}` : ""}`).join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  if (!open) return null;

  return (
    <section className="terminal" aria-label="Receipt feed terminal">
      <div
        className="resize-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the terminal"
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => event.buttons === 1 && setHeight(clamp(window.innerHeight - event.clientY))}
        onDoubleClick={() => setHeight(height > maxHeight() * 0.8 ? 300 : maxHeight())}
      />
      <header className="t-header">
        <div className="t-dots" aria-hidden>
          <button type="button" className="close" onClick={onClose} tabIndex={-1} />
          <i /><i />
        </div>
        <span className="t-title"><span className="live" />receipt feed <small>odii@pub402</small></span>
        <div className="t-filters" role="tablist">
          {FILTERS.map(({ id, label }) => (
            <button type="button" role="tab" key={id} aria-selected={filter === id} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
        <span className="spacer" />
        <button type="button" className="t-icon" onClick={() => void copy()} aria-label="Copy the log">
          {copied ? <Lucide.Check size={14} /> : <Lucide.Copy size={14} />}
        </button>
        <button type="button" className="t-icon" onClick={() => setClearedAt(lines.length)} aria-label="Clear the log"><Lucide.Eraser size={14} /></button>
        <button type="button" className="t-icon" onClick={() => setHeight(height > maxHeight() * 0.8 ? 300 : maxHeight())} aria-label="Toggle maximize"><Lucide.Maximize2 size={14} /></button>
        <button type="button" className="t-icon" onClick={onClose} aria-label="Close the terminal"><Lucide.X size={15} /></button>
      </header>

      <div
        className="t-body"
        ref={body}
        onScroll={(event) => {
          const element = event.currentTarget;
          setFollow(element.scrollHeight - element.scrollTop - element.clientHeight < 24);
        }}
      >
        {visible.length === 0 && <div className="t-empty">waiting for events… send a message as Postage Bot with a max price of 0 to see the 402.</div>}
        {visible.map((line) => (
          <React.Fragment key={line.key}>
            <div className={cx("t-line", expanded === line.key && "open")} onClick={() => setExpanded(expanded === line.key ? undefined : line.key)}>
              <span className="t-time">{line.time}</span>
              <span className={cx("t-tag", line.tone)}>{line.tag}</span>
              <span className="t-who">{line.who}</span>
              <span className="t-detail">
                {line.detail}
                {line.tx && (
                  <>
                    {"  "}
                    <a href={explorer(line.tx)} target="_blank" rel="noreferrer" onClick={(click) => click.stopPropagation()}>
                      tx {line.tx.slice(0, 8)}…{line.tx.slice(-6)} ↗
                    </a>
                  </>
                )}
              </span>
            </div>
            {expanded === line.key && <pre className="t-json">{JSON.stringify(line.raw, null, 2)}</pre>}
          </React.Fragment>
        ))}
        <div className="t-prompt"><span>odii@pub402</span> <b>~</b> % <i className="cursor" /></div>
        {!follow && (
          <button type="button" className="t-follow" onClick={() => setFollow(true)}>
            <Lucide.ArrowDownToLine size={13} />Follow
          </button>
        )}
      </div>
    </section>
  );
}
