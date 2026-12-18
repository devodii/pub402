import { Background, Handle, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import * as React from "react";
import type { ActorProfile, InboxEvent, PlaygroundState } from "../api";
import { Avatar, Badge, cx } from "../ui";

interface ActorData extends Record<string, unknown> {
  profile: ActorProfile;
  role: string;
  tone: "success" | "warning" | "primary";
  balance?: string;
  symbol: string;
  active: boolean;
}

function ActorNode({ data }: NodeProps<Node<ActorData>>) {
  return (
    <div className={cx("actor", data.active && "active")}>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <Avatar src={data.profile.avatar_url} name={data.profile.name} size={52} />
      <span className="name">{data.profile.name}</span>
      <span className="handle">{data.profile.handle}</span>
      <Badge tone={data.tone}>{data.role}</Badge>
      {data.balance !== undefined && (
        <span className="handle">
          {Number(data.balance).toFixed(2)} {data.symbol}
        </span>
      )}
    </div>
  );
}

const nodeTypes = { actor: ActorNode };

type Flow = { kind: "free" | "challenge" | "paid" | "refund" | "rejected"; label: string } | undefined;

const lastEvent = (events: InboxEvent[], handle: string, types: InboxEvent["type"][]) => [...events].reverse().find((event) => event.handle === handle && types.includes(event.type));

export function NodeGraph({ state, pulse, theme }: { state: PlaygroundState; pulse: boolean; theme: "light" | "dark" }) {
  const { profiles, events, balances, token } = state;

  const { nodes, edges } = React.useMemo(() => {
    const carol = lastEvent(events, profiles.carol.handle, ["accepted_free", "rejected"]);
    const bot = lastEvent(events, profiles.bot.handle, ["challenged", "accepted_paid", "accepted_free", "rejected"]);
    const refund = lastEvent(events, profiles.bot.handle, ["refunded"]);

    const botFlow: Flow = !bot
      ? undefined
      : bot.type === "challenged"
        ? { kind: "challenge", label: `402 · ${bot.price} ${token.code}` }
        : bot.type === "accepted_paid"
          ? { kind: "paid", label: `paid ${bot.price} ${token.code}` }
          : bot.type === "accepted_free"
            ? { kind: "free", label: "free" }
            : { kind: "rejected", label: bot.reason ?? "rejected" };
    const carolFlow: Flow = !carol ? undefined : carol.type === "accepted_free" ? { kind: "free", label: "free" } : { kind: "rejected", label: carol.reason ?? "rejected" };
    const refundFlow: Flow = refund ? { kind: "refund", label: `refund ${refund.price} ${token.code}` } : undefined;

    const edge = (id: string, source: string, target: string, flow: Flow): Edge[] =>
      flow ? [{ id, source, target, label: flow.label, className: flow.kind, animated: pulse, type: "smoothstep" }] : [{ id, source, target, type: "smoothstep", style: { strokeDasharray: "4 6" } }];

    const owner = (data: Partial<ActorData>): ActorData => ({ symbol: token.code, active: false, profile: profiles.odii, role: "Owner", tone: "primary", ...data });
    return {
      nodes: [
        { id: "carol", type: "actor", position: { x: 0, y: 10 }, data: owner({ profile: profiles.carol, role: "Friend · free", tone: "success" }) },
        { id: "bot", type: "actor", position: { x: 0, y: 230 }, data: owner({ profile: profiles.bot, role: "Stranger · pays", tone: "warning", balance: balances.bot }) },
        { id: "odii", type: "actor", position: { x: 430, y: 120 }, data: owner({ balance: balances.odii, active: pulse }) },
      ] satisfies Node<ActorData>[],
      edges: [...edge("carol-odii", "carol", "odii", carolFlow), ...edge("bot-odii", "bot", "odii", botFlow), ...edge("odii-bot", "odii", "bot", refundFlow)],
    };
  }, [events, profiles, balances, token.code, pulse]);

  return (
    <div className="card graph" aria-label="Live diagram of the three nodes">
      <span className="graph-title">Live network</span>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        forceColorMode={theme}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        panOnScroll={false}
        preventScrolling={false}
        minZoom={0.4}
      >
        <Background gap={22} size={1} />
      </ReactFlow>
    </div>
  );
}
