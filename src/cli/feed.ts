import type { EventType, InboxEvent } from "../store/store.js";

const LABELS: Readonly<Record<EventType, string>> = {
  accepted_free: "FREE",
  accepted_paid: "PAID",
  challenged: "402",
  rejected: "REJECT",
  follow_requested: "FOLLOW",
  follow_approved: "APPROVE",
  replied: "REPLY",
  refunded: "REFUND",
  refund_skipped: "SKIPPED",
  ignored: "IGNORED",
};

const shortHash = (hash: string): string => `${hash.slice(0, 4)}...${hash.slice(-3)}`;

function detail(event: InboxEvent): string {
  switch (event.type) {
    case "challenged":
      return "challenged";
    case "accepted_paid":
    case "refunded":
      return [event.tx_hash && `tx ${shortHash(event.tx_hash)}`, event.message_id && `message ${event.message_id}`]
        .filter(Boolean)
        .join("  ");
    case "accepted_free":
    case "replied":
      return event.message_id ? `message ${event.message_id}` : "";
    default:
      return event.reason ?? "";
  }
}

export function formatEvent(event: InboxEvent): string {
  const time = event.ts.slice(11, 19);
  const amount = event.price ? `${event.price} ${event.asset ?? ""}`.trim() : "";
  return [time.padEnd(10), LABELS[event.type].padEnd(8), event.handle.padEnd(30), amount.padEnd(15), detail(event)]
    .join(" ")
    .trimEnd();
}
