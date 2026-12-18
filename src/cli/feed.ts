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

export function formatEvent(event: InboxEvent): string {
  const time = event.ts.slice(11, 19);
  const amount = event.price ? `${event.price} ${event.asset ?? ""}`.trim() : "";
  const tx = event.tx_hash ? `tx ${event.tx_hash.slice(0, 4)}...${event.tx_hash.slice(-3)}` : "";
  const message = event.message_id ? `message ${event.message_id}` : "";

  let detail: string;
  switch (event.type) {
    case "challenged":
      detail = "challenged";
      break;
    case "accepted_paid":
    case "refunded":
      detail = [tx, message].filter(Boolean).join("  ");
      break;
    case "accepted_free":
    case "replied":
      detail = message;
      break;
    default:
      detail = event.reason ?? "";
  }
  return [time.padEnd(10), LABELS[event.type].padEnd(8), event.handle.padEnd(30), amount.padEnd(15), detail].join(" ").trimEnd();
}
