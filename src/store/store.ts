import type { Follower, InboxEvent, Message, Receipt, Refund } from "../api/generated/index.js";

export type { Follower, InboxEvent, Message, Receipt, Refund };

export interface CachedActor {
  readonly document: Readonly<Record<string, unknown>>;
  readonly fetched_at: string;
}

export interface SeenActivity {
  readonly seen_at: string;
}

export interface ConsumedPayment {
  readonly consumed_at: string;
  readonly tx_hash?: string;
}

export type EventType = InboxEvent["type"];

export interface Collection<V> {
  get(key: string): V | undefined;
  values(): V[];
  set(key: string, value: V): Promise<void>;
  delete(key: string): Promise<boolean>;
}

export interface CollectionValues {
  readonly messages: Message;
  readonly followers: Follower;
  readonly actors: CachedActor;
  readonly seenActivities: SeenActivity;
  readonly payments: ConsumedPayment;
}

export type CollectionName = keyof CollectionValues;

export type Store = {
  readonly [Name in CollectionName]: Collection<CollectionValues[Name]>;
} & {
  appendEvent(event: InboxEvent): Promise<void>;
  readEvents(): InboxEvent[];
};
