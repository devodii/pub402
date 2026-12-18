import * as HoverCard from "@radix-ui/react-hover-card";
import * as Lucide from "lucide-react";
import * as React from "react";
import { Button } from "./ui";

const STEPS = [
  { icon: Lucide.UserCheck, title: "Trust", text: "Followed accounts, trusted domains and approved followers are delivered free." },
  { icon: Lucide.ReceiptText, title: "402", text: "Everyone else gets a 402 with a price. Each paid message from a domain doubles the next one." },
  { icon: Lucide.Coins, title: "Pay", text: "The sender signs a Stellar payment, a facilitator settles it, and the message lands. Replays are rejected." },
  { icon: Lucide.Undo2, title: "Refund", text: "Reply to a paid message and the postage goes straight back." },
];

export function HowItWorks() {
  return (
    <HoverCard.Root openDelay={80} closeDelay={120}>
      <HoverCard.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label="How it works">
          <Lucide.Info size={17} />
        </Button>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content className="how-card" align="end" sideOffset={8}>
          <h3>Spam protection with a price</h3>
          <p className="lede">An ActivityPub inbox gated by x402 payments on Stellar.</p>
          <ol>
            {STEPS.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <Icon size={16} aria-hidden />
                <div>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
