export interface Receipt {
  readonly amount: string;
  readonly asset: string;
  readonly payer: string;
  readonly tx_hash: string;
  readonly settled_at: string;
}

export type Refund =
  | { readonly status: "refunded"; readonly tx_hash: string; readonly amount: string; readonly refunded_at: string }
  | { readonly status: "skipped"; readonly reason: string; readonly skipped_at: string };

export interface Message {
  readonly id: string;
  readonly activity_id: string;
  readonly object_id: string;
  readonly from_actor: string;
  readonly from_handle: string;
  readonly content: string;
  readonly received_at: string;
  readonly paid: boolean;
  readonly receipt?: Receipt;
  readonly replied_at?: string;
  readonly refund?: Refund;
}

export interface Follower {
  readonly actor: string;
  readonly inbox: string;
  readonly state: "pending" | "approved";
  readonly requested_at: string;
  readonly approved_at?: string;
  readonly follow_activity_id: string;
}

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

export type EventType =
  | "accepted_free"
  | "accepted_paid"
  | "challenged"
  | "rejected"
  | "follow_requested"
  | "follow_approved"
  | "replied"
  | "refunded"
  | "refund_skipped"
  | "ignored";

export interface InboxEvent {
  readonly ts: string;
  readonly type: EventType;
  readonly actor: string;
  readonly handle: string;
  readonly price?: string;
  readonly asset?: string;
  readonly tx_hash?: string;
  readonly message_id?: string;
  readonly reason?: string;
}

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
