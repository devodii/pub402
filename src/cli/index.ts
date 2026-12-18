#!/usr/bin/env node
import { Command } from "commander";
import { readFile, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import { AdminError, createAdminClient, unwrap } from "../client/admin.js";
import { ConfigError, loadConfig } from "../config/load.js";
import { startNode } from "../server/app.js";
import { createContext } from "../server/context.js";
import { createHttpFacilitator } from "../pay/facilitator.js";
import { runDemo } from "../demo/run.js";
import { formatEvent } from "./feed.js";

const program = new Command().name("pub402").option("--config <path>", "path to inbox.yaml");

const configPath = (): string | undefined => program.opts<{ config?: string }>().config;

async function admin() {
  const { server } = await loadConfig(configPath());
  return createAdminClient(server.admin_port);
}

const print = (value: unknown): void => console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));

function action<Args extends unknown[]>(run: (...args: Args) => Promise<void>) {
  return async (...args: Args): Promise<void> => {
    try {
      await run(...args);
    } catch (error) {
      console.error((error as Error).message);
      process.exitCode = error instanceof AdminError && error.status === 404 ? 1 : 2;
    }
  };
}

program
  .command("init")
  .description("write an inbox.yaml")
  .requiredOption("--username <name>")
  .requiredOption("--public-url <url>")
  .requiredOption("--pay-to <G...>", "Stellar account that receives postage")
  .option("--out <path>", "output file", "inbox.yaml")
  .action(
    action(async ({ username, publicUrl, payTo, out }: { username: string; publicUrl: string; payTo: string; out: string }) => {
      const config = parse(await readFile(new URL("../../inbox.example.yaml", import.meta.url), "utf8"));
      Object.assign(config.actor, { username, name: username });
      Object.assign(config.server, { public_url: publicUrl, port: Number(new URL(publicUrl).port) || 4020 });
      config.stellar.pay_to = payTo;
      config.policy.free.following = [];
      await writeFile(out, stringify(config), { flag: "wx" });
      console.log(`wrote ${out}`);
    }),
  );

program
  .command("start")
  .description("start the node")
  .action(
    action(async () => {
      const config = await loadConfig(configPath());
      const { url, api_key_env } = config.stellar.facilitator;
      const facilitator = createHttpFacilitator({ url, apiKey: api_key_env ? process.env[api_key_env] : undefined });
      const node = await startNode(await createContext(config, { facilitator }));
      const { public_url } = config.server;
      console.log(`handle  @${config.actor.username}@${new URL(public_url).host}`);
      console.log(`actor   ${public_url}/users/${config.actor.username}`);
      console.log(`policy  ${public_url}/policy`);
      process.once("SIGINT", () => void node.stop().then(() => process.exit(0)));
    }),
  );

program
  .command("feed")
  .description("tail the receipt feed")
  .action(
    action(async () => {
      const client = await admin();
      for (let after = 0; ; await new Promise((resolve) => setTimeout(resolve, 1000))) {
        const page = await unwrap(client.events.$get({ query: { after: String(after) } }));
        page.events.forEach((event) => console.log(formatEvent(event)));
        after = page.next;
      }
    }),
  );

program
  .command("inbox")
  .option("--limit <n>", "number of messages", "20")
  .action(
    action(async ({ limit }: { limit: string }) => {
      const messages = await unwrap((await admin()).messages.$get({ query: { limit } }));
      messages.forEach((m) =>
        console.log(`${m.id}  ${m.from_handle.padEnd(30)} ${m.paid ? `paid ${m.receipt?.amount} ${m.receipt?.asset}` : "free"}  ${m.content.slice(0, 60)}`),
      );
    }),
  );

program
  .command("read <id>")
  .action(
    action(async (id: string) => {
      const messages = await unwrap((await admin()).messages.$get({ query: { limit: "200" } }));
      const message = messages.find((m) => m.id === id);
      if (!message) throw new AdminError(`no message ${id}`, 404);
      print(message);
    }),
  );

program
  .command("reply <id> <text>")
  .action(action(async (id: string, text: string) => print(await unwrap((await admin()).reply.$post({ json: { message_id: id, text } })))));

program
  .command("accept <id>")
  .description("refund without replying")
  .action(action(async (id: string) => print(await unwrap((await admin()).accept.$post({ json: { message_id: id } })))));

program.command("followers").action(action(async () => print(await unwrap((await admin()).followers.$get()))));

program
  .command("approve <handle>")
  .action(action(async (handle: string) => print(await unwrap((await admin()).followers.approve.$post({ json: { handle } })))));

program
  .command("reject <handle>")
  .action(action(async (handle: string) => print(await unwrap((await admin()).followers.reject.$post({ json: { handle } })))));

program
  .command("policy <target>")
  .description("print another node's postage policy (handle or URL)")
  .action(
    action(async (target: string) => {
      const [, , host] = /^@?([^@]+)@(.+)$/.exec(target) ?? [];
      const origin = host ? `${/^localhost/.test(host) ? "http" : "https"}://${host}` : new URL(target).origin;
      const response = await fetch(`${origin}/policy`);
      if (!response.ok) throw new AdminError(`${origin}/policy answered ${response.status}`, 404);
      print(await response.json());
    }),
  );

program
  .command("send <to> <text>")
  .description("send a note, paying postage if required")
  .requiredOption("--max-price <amount>")
  .action(
    action(async (to: string, text: string, { maxPrice }: { maxPrice: string }) => {
      const result = await unwrap((await admin()).send.$post({ json: { to, text, max_price: maxPrice } }));
      print(result);
      if (result.status === "refused_price" || result.status === "failed") process.exitCode = 1;
    }),
  );

program.command("playground").description("run the hosted playground server").action(action(async () => void (await import("../playground/index.js"))));

program.command("demo").description("run the self-contained testnet demo").action(action(async () => void (process.exitCode = await runDemo())));

await program.parseAsync().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exitCode = 2;
});
