import * as Lucide from "lucide-react";
import * as React from "react";
import type { ActorProfile, InboxEvent, PlaygroundState } from "../api";
import { AnimatedNumber, Avatar, Badge, Button, Input, Label, Textarea, cx } from "../ui";
import { NodeGraph } from "./NodeGraph";
import { Dialog, Select } from "./overlays";
import { explorer, usePlayground } from "./usePlayground";

const AMOUNT = /^\d+(\.\d{1,7})?$/;
const TOKEN_CODE = /^[A-Z0-9]{2,12}$/;
const short = (hash: string): string => `${hash.slice(0, 4)}…${hash.slice(-4)}`;
const isUrl = (value: string): boolean => URL.canParse(value) && /^https?:/.test(value);

const TAGS: Record<InboxEvent["type"], string> = {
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

type Pg = ReturnType<typeof usePlayground>;

function TokenPicker({ state, pg }: { state: PlaygroundState; pg: Pg }) {
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [icon, setIcon] = React.useState("");
  const codeValid = TOKEN_CODE.test(code);
  const taken = state.tokens.some((token) => token.code === code);
  const iconValid = icon === "" || isUrl(icon);
  const previewUrl = isUrl(icon) ? icon : `https://api.dicebear.com/9.x/shapes/svg?seed=${code || "TOKEN"}`;

  return (
    <>
      <div className="token-select">
        <Select
          label="Token"
          value={state.token.code}
          disabled={pg.busy !== undefined}
          onValueChange={(value) => void pg.reset({ token: value })}
          options={state.tokens.map((token) => ({
            value: token.code,
            label: (
              <span className="token-chip">
                <Avatar src={token.icon_url ?? ""} name={token.code} size={18} />
                {token.code}
                <small>{short(token.contract)}</small>
              </span>
            ),
          }))}
        />
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Issue your own token"
        description="Creates a real asset and its Soroban contract on Stellar testnet. It takes about 15 seconds."
        trigger={<Button variant="secondary"><Lucide.Plus size={15} />Issue token</Button>}
      >
        <form
          
          onSubmit={async (event) => {
            event.preventDefault();
            if (await pg.issueToken(code, icon)) {
              setOpen(false);
              await pg.reset({ token: code });
              setCode("");
              setIcon("");
            }
          }}
        >
          <div className="field">
            <Label htmlFor="code">Asset code</Label>
            <Input id="code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="MYCOIN" maxLength={12} autoComplete="off" aria-invalid={code !== "" && (!codeValid || taken)} />
            <p className="hint">{taken ? "That code is already issued here." : "2 to 12 capital letters or digits."}</p>
          </div>
          <div className="field">
            <Label htmlFor="icon">Icon URL (optional)</Label>
            <Input id="icon" type="url" value={icon} onChange={(event) => setIcon(event.target.value)} placeholder="https://…" aria-invalid={!iconValid} />
          </div>
          <div className="field preview">
            <Avatar src={previewUrl} name={code || "T"} size={40} />
            <div>
              <strong>{code || "TOKEN"}</strong>
              <p className="hint" style={{ margin: 0 }}>Every token is a free testnet demo asset.</p>
            </div>
          </div>
          <div className="actions">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={pg.busy === "issue"} disabled={!codeValid || taken || !iconValid}>
              {pg.busy === "issue" ? "Issuing…" : "Issue token"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

function PeopleDialog({ state, pg }: { state: PlaygroundState; pg: Pg }) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<Record<string, { name: string; avatar_url: string }>>({});
  React.useEffect(() => {
    if (open) setDraft(Object.fromEntries(Object.entries(state.profiles).map(([key, profile]) => [key, { name: profile.name, avatar_url: profile.avatar_url }])));
  }, [open, state.profiles]);
  const valid = Object.values(draft).every((profile) => profile.name.trim() !== "" && isUrl(profile.avatar_url));

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title="Edit people"
      description="Names and avatar URLs are served from each actor's ActivityPub profile, so any fediverse client shows them too."
      trigger={<Button variant="secondary"><Lucide.Users size={15} />People</Button>}
    >
      <form
        className="people-edit"
        onSubmit={async (event) => {
          event.preventDefault();
          setOpen(false);
          await pg.reset({ profiles: draft });
        }}
      >
        {Object.entries(draft).map(([key, profile]) => (
          <div className="person-row" key={key}>
            <Avatar src={profile.avatar_url} name={profile.name} size={44} />
            <div className="fields">
              <Label htmlFor={`${key}-name`}>{key === "odii" ? "Inbox owner" : key === "carol" ? "Friend" : "Stranger"}</Label>
              <Input id={`${key}-name`} value={profile.name} maxLength={32} onChange={(event) => setDraft({ ...draft, [key]: { ...profile, name: event.target.value } })} aria-invalid={profile.name.trim() === ""} />
              <Input aria-label={`${key} avatar URL`} type="url" value={profile.avatar_url} onChange={(event) => setDraft({ ...draft, [key]: { ...profile, avatar_url: event.target.value } })} aria-invalid={!isUrl(profile.avatar_url)} />
            </div>
          </div>
        ))}
        <div className="actions">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" disabled={!valid}>Apply and restart</Button>
        </div>
      </form>
    </Dialog>
  );
}

function Composer({ state, pg }: { state: PlaygroundState; pg: Pg }) {
  const [as, setAs] = React.useState<"bot" | "carol">("bot");
  const [text, setText] = React.useState("Hi Odii, I'd love to talk about a collaboration.");
  const [maxPrice, setMaxPrice] = React.useState("1");
  const priceValid = AMOUNT.test(maxPrice);
  const canSend = text.trim() !== "" && (as === "carol" || priceValid) && pg.busy === undefined;
  const submit = () => canSend && void pg.send(as, text.trim(), as === "carol" ? "0" : maxPrice);

  return (
    <form
      className="card panel"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h3>Send a message</h3>
      <div className="field">
        <div className="segmented" role="radiogroup" aria-label="Send as">
          {(["bot", "carol"] as const).map((key) => (
            <button type="button" key={key} role="radio" aria-checked={as === key} onClick={() => setAs(key)}>
              <Avatar src={state.profiles[key].avatar_url} name={state.profiles[key].name} size={20} />
              {state.profiles[key].name}
            </button>
          ))}
        </div>
        <p className="hint">{as === "carol" ? "Odii follows Carol, so she's delivered free." : "A stranger. Odii answers with a 402 and a price."}</p>
      </div>
      <div className="field">
        <Label htmlFor="text">Message</Label>
        <Textarea
          id="text"
          value={text}
          maxLength={280}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") submit();
          }}
        />
        <div className="counter">{text.length}/280</div>
      </div>
      {as === "bot" && (
        <div className="field">
          <Label htmlFor="max">Max price</Label>
          <div className="input-group">
            <Input id="max" inputMode="decimal" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} aria-invalid={!priceValid} />
            <span className="suffix">{state.token.code}</span>
          </div>
          <p className="hint">Postage right now is <strong>{state.price} {state.token.code}</strong>. Set 0 to see the 402 without paying.</p>
        </div>
      )}
      <Button type="submit" style={{ width: "100%", marginTop: "1rem" }} loading={pg.busy === "send"} disabled={!canSend}>
        <Lucide.Send size={15} />
        {pg.busy === "send" ? "Sending…" : "Send message"}
      </Button>
    </form>
  );
}

function Feed({ state }: { state: PlaygroundState }) {
  const events = [...state.events].reverse().slice(0, 40);
  return (
    <div className="card panel">
      <h3>Receipt feed</h3>
      {events.length === 0 ? (
        <p className="empty">Nothing yet.</p>
      ) : (
        <div className="log">
          {events.map((event, index) => (
            <div className="log-line" key={`${event.ts}-${events.length - index}`}>
              <span>{event.ts.slice(11, 19)}</span>
              <span className={cx("tag", TAGS[event.type] === "402" ? "CHALLENGE" : TAGS[event.type])}>{TAGS[event.type]}</span>
              <span className="what">
                {event.handle.split("@")[1]}
                {event.price && ` · ${event.price} ${event.asset ?? ""}`}
                {event.reason && event.type !== "challenged" && ` · ${event.reason}`}
                {event.tx_hash && (
                  <>
                    {" · "}
                    <a className="tx" href={explorer(event.tx_hash)} target="_blank" rel="noreferrer">{short(event.tx_hash)}</a>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Inbox({ state, pg }: { state: PlaygroundState; pg: Pg }) {
  const byHandle = (handle: string): ActorProfile | undefined => Object.values(state.profiles).find((profile) => profile.handle === handle);
  return (
    <div className="card panel">
      <h3>
        Odii's inbox <Badge>{state.messages.length}</Badge>
      </h3>
      {state.messages.length === 0 ? (
        <p className="empty">No messages yet.</p>
      ) : (
        <div className="messages">
          {state.messages.map((message) => {
            const sender = byHandle(message.from_handle);
            return (
              <div className="message" key={message.id}>
                <Avatar src={sender?.avatar_url ?? ""} name={sender?.name ?? message.from_handle} size={34} />
                <div>
                  <div className="who">
                    {sender?.name ?? message.from_handle}
                    {message.paid ? <Badge tone="info">paid {message.receipt?.amount} {message.receipt?.asset}</Badge> : <Badge tone="success">free</Badge>}
                  </div>
                  <div className="text">{message.content}</div>
                  <div className="meta">
                    {message.receipt && <a className="tx" href={explorer(message.receipt.tx_hash)} target="_blank" rel="noreferrer">tx {short(message.receipt.tx_hash)}</a>}
                    {message.refund?.status === "refunded" && <Badge tone="info">refunded {message.refund.amount}</Badge>}
                    {message.paid && !message.replied_at && (
                      <Button size="sm" variant="secondary" disabled={pg.busy !== undefined} loading={pg.busy === "reply"} onClick={() => void pg.reply(message.id)}>
                        <Lucide.Undo2 size={13} />Reply and refund
                      </Button>
                    )}
                    {message.replied_at && <Badge>replied</Badge>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Playground({ theme }: { theme: "light" | "dark" }) {
  const pg = usePlayground();
  const { state } = pg;
  const [pulse, setPulse] = React.useState(false);
  const [tour, setTour] = React.useState<Array<"pending" | "running" | "done" | "failed">>([]);
  const eventCount = state?.events.length ?? 0;

  React.useEffect(() => {
    if (eventCount === 0) return;
    setPulse(true);
    const timer = setTimeout(() => setPulse(false), 1400);
    return () => clearTimeout(timer);
  }, [eventCount]);

  if (!state) {
    return pg.offline ? (
      <div className="card panel empty">
        The playground server is waking up or unreachable.{" "}
        <Button size="sm" variant="secondary" onClick={() => void pg.refresh()}>Try again</Button>
      </div>
    ) : (
      <div className="skeleton" aria-busy="true" />
    );
  }

  const steps = [
    { title: "Carol, a friend, writes to Odii", detail: "Odii follows Carol, so it's free.", run: async () => (await pg.send("carol", "Hi Odii, it's Carol!", "0"))?.status === "delivered_free" },
    { title: "A stranger tries with a max price of 0", detail: "The node answers 402 with a price. Nothing is paid.", run: async () => (await pg.send("bot", "Hello from a stranger", "0"))?.status === "refused_price" },
    { title: "The stranger pays the postage", detail: "A real Stellar payment settles, then the message lands.", run: async () => (await pg.send("bot", "Hello again, now with postage", "1"))?.status === "delivered_paid" },
    { title: "Someone replays that payment proof", detail: "Each proof works once, so it's rejected.", run: async () => (await pg.attack("replay"))?.ok === true },
    { title: "Someone spoofs Carol", detail: "Wrong key, so 401. A forged request never gets a 402.", run: async () => (await pg.attack("spoof"))?.ok === true },
    {
      title: "Odii replies and the postage comes back",
      detail: "A refund transaction goes to the payer.",
      run: async () => {
        const fresh = await pg.refresh();
        const message = fresh?.messages.find((candidate) => candidate.paid && !candidate.replied_at);
        return message ? (await pg.reply(message.id)) !== undefined : false;
      },
    },
  ];

  async function runTour(): Promise<void> {
    setTour(steps.map(() => "pending"));
    for (const [index, step] of steps.entries()) {
      setTour((current) => current.map((value, position) => (position === index ? "running" : value)));
      const ok = await step.run().catch(() => false);
      setTour((current) => current.map((value, position) => (position === index ? (ok ? "done" : "failed") : value)));
      if (!ok) return;
    }
  }

  const touring = tour.includes("running");

  return (
    <div className="playground">
      <div className="toolbar">
        <TokenPicker state={state} pg={pg} />
        <PeopleDialog state={state} pg={pg} />
        <span className="spacer" />
        <div className="stats">
          <span>Postage <strong>{state.price} {state.token.code}</strong></span>
          <i />
          <span>Bot <strong><AnimatedNumber value={Number(state.balances.bot)} /></strong></span>
          <i />
          <span>Odii <strong><AnimatedNumber value={Number(state.balances.odii)} /></strong></span>
        </div>
        <Button variant="ghost" loading={pg.busy === "reset"} disabled={pg.busy !== undefined || touring} onClick={() => void pg.reset()}>
          <Lucide.RotateCcw size={15} />Reset
        </Button>
        <Button loading={touring} disabled={pg.busy !== undefined && !touring} onClick={() => void runTour()}>
          <Lucide.Play size={15} />{touring ? "Running…" : "Guided tour"}
        </Button>
      </div>

      <div className="play-grid">
        <div className="stack">
          <Composer state={state} pg={pg} />
          <div className="card panel">
            <h3>Attacks and follows</h3>
            <div className="row">
              <Button variant="secondary" size="sm" loading={pg.busy === "replay"} disabled={pg.busy !== undefined} onClick={() => void pg.attack("replay")}><Lucide.Repeat size={14} />Replay payment</Button>
              <Button variant="secondary" size="sm" loading={pg.busy === "spoof"} disabled={pg.busy !== undefined} onClick={() => void pg.attack("spoof")}><Lucide.VenetianMask size={14} />Spoof Carol</Button>
              <Button variant="secondary" size="sm" loading={pg.busy === "follow"} disabled={pg.busy !== undefined} onClick={() => void pg.follow()}><Lucide.UserPlus size={14} />Bot follows Odii</Button>
              <Button variant="secondary" size="sm" loading={pg.busy === "approve"} disabled={pg.busy !== undefined} onClick={() => void pg.approve()}><Lucide.UserCheck size={14} />Approve bot</Button>
            </div>
          </div>
        </div>

        <div className="stack">
          <NodeGraph state={state} pulse={pulse} theme={theme} />
          {tour.length > 0 && (
            <div className="card panel">
              <h3>Guided tour</h3>
              <ol className="tour">
                {steps.map((step, index) => (
                  <li key={step.title} data-state={tour[index]}>
                    <span className="mark">
                      {tour[index] === "done" ? <Lucide.Check size={15} /> : tour[index] === "failed" ? <Lucide.X size={15} /> : tour[index] === "running" ? <span className="spinner" /> : index + 1}
                    </span>
                    <span>{step.title}<small>{step.detail}</small></span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="two">
            <Feed state={state} />
            <Inbox state={state} pg={pg} />
          </div>
        </div>
      </div>

      <div className="toasts" aria-live="polite">
        {pg.log.map((entry) => (
          <div className={cx("toast", entry.tone)} key={entry.id}>
            <p>
              {entry.text}{" "}
              {entry.tx && <a className="tx" href={explorer(entry.tx)} target="_blank" rel="noreferrer">tx {short(entry.tx)}</a>}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
