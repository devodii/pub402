import { createMcpHandler } from "mcp-handler";
import { isActor } from "@fedify/vocab";
import { z } from "zod";
import { zGetPolicyResponse, zListMessagesQuery, zSendMessageBody } from "../../api/generated/zod.gen.js";
import { send } from "../../client/send.js";
import type { AppContext } from "../context.js";

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

export const mcpHandler = (node: AppContext) =>
  createMcpHandler(
    (server) => {
      server.registerTool(
        "inspect_inbox_policy",
        {
          title: "Inspect an inbox policy",
          description: "Fetch the postage policy of a pub402 inbox: network, asset, base price, surge rules and refund terms.",
          inputSchema: z.object({ handle: z.string().describe('Handle such as "@alice@example.com", or an actor URL') }),
        },
        async ({ handle }) => {
          const ctx = node.federation.createContext(new URL(node.config.server.public_url), undefined);
          const actor = await ctx.lookupObject(handle);
          if (!isActor(actor) || !actor.id) throw new Error(`${handle} is not an ActivityPub actor`);
          const response = await fetch(`${actor.id.origin}/policy`, { redirect: "error" });
          if (!response.ok) throw new Error(`${actor.id.origin}/policy answered ${response.status}`);
          return json(zGetPolicyResponse.parse(await response.json()));
        },
      );

      server.registerTool(
        "send_paid_note",
        {
          title: "Send a note, paying postage if required",
          description: "Sends a direct note from this node. Pays the recipient's postage from this node's Stellar account, but never more than max_price.",
          inputSchema: zSendMessageBody,
        },
        async ({ to, text, max_price }) => json(await send(node, { to, text, maxPrice: max_price })),
      );

      server.registerTool(
        "list_messages",
        {
          title: "List recent messages",
          description: "Newest messages in this node's inbox, with sender, paid or free, and receipt.",
          inputSchema: zListMessagesQuery,
        },
        async ({ limit }) =>
          json(
            node.store.messages
              .values()
              .sort((left, right) => right.received_at.localeCompare(left.received_at))
              .slice(0, limit),
          ),
      );
    },
    { serverInfo: { name: "pub402", version: "0.1.0" } },
  );
