import type { AppContext } from "../server/context.js";
import type { InboxEvent } from "./store.js";

export const record = ({ store, now }: Pick<AppContext, "store" | "now">, event: Omit<InboxEvent, "ts">): Promise<void> =>
  store.appendEvent({ ts: now().toISOString(), ...event });
