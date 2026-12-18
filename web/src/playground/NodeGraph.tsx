import * as Lucide from "lucide-react";
import * as XY from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import * as React from "react";
import type { ActorProfile, InboxEvent, PlaygroundState } from "@pub402/api";
import { AnimatedNumber, Avatar, Badge, cx } from "../ui";

type Kind = "free" | "challenge" | "paid" | "refund" | "rejected";

interface ActorData extends Record<string, unknown> {
  profile: ActorProfile;
  role: string;
  tone: "success" | "warning" | "info";
  balance?: number;
  symbol: string;
  active: boolean;
}

interface FlowData extends Record<string, unknown> {
  kind?: Kind;
  label?: string;
  pulse: boolean;
  run: number;
}

function ActorNode({ data }: XY.NodeProps<XY.Node<ActorData>>) {
  return (
    <div className={cx("actor", data.active && "active")}>
      <XY.Handle id="in" type="target" position={XY.Position.Left} />
      <XY.Handle id="out" type="source" position={XY.Position.Right} />
      <XY.Handle id="b-in" type="target" position={XY.Position.Bottom} />
      <XY.Handle id="b-out" type="source" position={XY.Position.Bottom} />
      <Avatar src={data.profile.avatar_url} name={data.profile.name} size={60} />
      <div className="who">
        <span className="name">{data.profile.name}</span>
        <span className="handle">{data.profile.handle}</span>
        <div className="meta">
          <Badge tone={data.tone}>{data.role}</Badge>
          {data.balance !== undefined && (
            <span className="bal">
              <AnimatedNumber value={data.balance} /> {data.symbol}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function FlowEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: XY.EdgeProps<XY.Edge<FlowData>>) {
  const [path, labelX, labelY] = XY.getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.35 });
  return (
    <>
      <path id={id} d={path} className={cx("flow-path", data?.kind)} />
      {data?.pulse && data.kind && (
        <circle key={data.run} r="4.5" className={cx("packet", data.kind)}>
          <animateMotion dur="1.1s" path={path} fill="freeze" />
          <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.85;1" dur="1.1s" fill="freeze" />
        </circle>
      )}
      {data?.label && data.kind && (
        <XY.EdgeLabelRenderer>
          <div className={cx("edge-label", data.kind)} style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>
            <span>{data.label}</span>
          </div>
        </XY.EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { actor: ActorNode };
const edgeTypes = { flow: FlowEdge };

const latest = (events: InboxEvent[], handle: string, types: InboxEvent["type"][]) =>
  [...events].reverse().find((event) => event.handle === handle && types.includes(event.type));

export function NodeGraph({ state, pulse, theme }: { state: PlaygroundState; pulse: boolean; theme: "light" | "dark" }) {
  const empty = state.events.length === 0;
  const { profiles, events, balances, token } = state;

  const { nodes, edges } = React.useMemo(() => {
    const newest = events.at(-1);
    const flow = (event: InboxEvent | undefined, kind: Kind | undefined, label: string | undefined): FlowData => ({
      ...(kind ? { kind } : {}),
      ...(label ? { label } : {}),
      pulse: pulse && event !== undefined && event === newest,
      run: events.length,
    });

    const carol = latest(events, profiles.carol.handle, ["accepted_free", "rejected"]);
    const bot = latest(events, profiles.bot.handle, ["challenged", "accepted_paid", "accepted_free", "rejected"]);
    const refund = latest(events, profiles.bot.handle, ["refunded"]);
    const price = (event: InboxEvent) => `${event.price} ${token.code}`;

    const botData = !bot
      ? flow(undefined, undefined, undefined)
      : bot.type === "challenged"
        ? flow(bot, "challenge", `402 · ${price(bot)}`)
        : bot.type === "accepted_paid"
          ? flow(bot, "paid", `paid ${price(bot)}`)
          : bot.type === "accepted_free"
            ? flow(bot, "free", "free")
            : flow(bot, "rejected", bot.reason ?? "rejected");

    const actor = (data: Partial<ActorData>): ActorData => ({ symbol: token.code, active: false, profile: profiles.odii, role: "Owner", tone: "info", ...data });
    const edge = (id: string, source: string, target: string, data: FlowData, handles: { out: string; in: string }): XY.Edge<FlowData> => ({
      id, source, target, type: "flow", data, sourceHandle: handles.out, targetHandle: handles.in,
    });

    return {
      nodes: [
        { id: "carol", type: "actor", position: { x: 0, y: 0 }, data: actor({ profile: profiles.carol, role: "Friend", tone: "success" }) },
        { id: "bot", type: "actor", position: { x: 0, y: 330 }, data: actor({ profile: profiles.bot, role: "Stranger", tone: "warning", balance: Number(balances.bot) }) },
        { id: "odii", type: "actor", position: { x: 640, y: 165 }, data: actor({ balance: Number(balances.odii), active: pulse }) },
      ] satisfies XY.Node<ActorData>[],
      edges: [
        edge("carol-odii", "carol", "odii", !carol ? flow(undefined, undefined, undefined) : carol.type === "accepted_free" ? flow(carol, "free", "free") : flow(carol, "rejected", carol.reason ?? "rejected"), { out: "out", in: "in" }),
        edge("bot-odii", "bot", "odii", botData, { out: "out", in: "in" }),
        edge("odii-bot", "odii", "bot", refund ? flow(refund, "refund", `refund ${price(refund)}`) : flow(undefined, undefined, undefined), { out: "b-out", in: "b-in" }),
      ],
    };
  }, [events, profiles, balances, token.code, pulse]);

  return (
    <div className="card graph" aria-label="Live diagram of the three nodes">
      <span className="graph-title"><span className="live" /> Live network</span>
      {empty && (
        <div className="graph-hint">
          <Lucide.MousePointerClick size={16} />
          Nothing has happened yet. Start with step 1 on the left and watch it flow.
        </div>
      )}
      <XY.ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        forceColorMode={theme}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1.5 }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        panOnScroll={false}
        preventScrolling={false}
        minZoom={0.4}
        maxZoom={1.5}
      />
    </div>
  );
}
