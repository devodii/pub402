import * as React from "react";
import { Button } from "./ui";

const Playground = React.lazy(() => import("./playground/Playground"));

const REPO = "https://github.com/devodii/pub402";

export function App() {
  const [theme, setTheme] = React.useState<"light" | "dark">(() => (document.documentElement.dataset["theme"] === "dark" ? "dark" : "light"));
  React.useEffect(() => {
    document.documentElement.dataset["theme"] = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  return (
    <>
      <header className="site-header">
        <div className="container">
          <a className="brand" href="#top">
            <img src="./logo.svg" alt="" />
            pub402
          </a>
          <nav aria-label="Main">
            <a href="#playground">Playground</a>
            <a href="#how">How it works</a>
            <a href={REPO}>GitHub</a>
            <Button variant="ghost" size="icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
              {theme === "dark" ? "☀" : "☾"}
            </Button>
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="container">
            <span className="badge primary eyebrow">ActivityPub · x402 · Stellar</span>
            <h1>
              Spam protection <em>with a price.</em>
            </h1>
            <p className="lede">
              Friends message you for free. Strangers and AI agents pay a few cents of postage on Stellar. Reply, and it's refunded. Open standards, no accounts.
            </p>
            <div className="cta">
              <a href="#playground"><Button size="lg">Try it live</Button></a>
              <a href={REPO}><Button size="lg" variant="outline">View the code</Button></a>
            </div>
          </div>
        </section>

        <section className="block" id="playground">
          <div className="container">
            <div className="section-head">
              <h2>Playground</h2>
              <p>
                Real nodes, real Stellar testnet transactions. Odii's inbox is open to everyone, so see what happens when a friend, a stranger and an attacker all knock.
              </p>
            </div>
            <React.Suspense fallback={<div className="skeleton" aria-busy="true" />}>
              <Playground theme={theme} />
            </React.Suspense>
          </div>
        </section>

        <section className="block" id="how">
          <div className="container">
            <div className="section-head">
              <h2>How it works</h2>
              <p>Every delivery is signature-checked first. Then the inbox decides who pays.</p>
            </div>
            <div className="steps">
              <div className="card step-card"><h3>Trust</h3><p>People you follow, trusted domains and approved followers are delivered free.</p></div>
              <div className="card step-card"><h3>402</h3><p>Everyone else gets <code>402 Payment Required</code> with a price. Each paid message from a domain doubles the next one.</p></div>
              <div className="card step-card"><h3>Pay</h3><p>The sender signs a Stellar payment, a facilitator settles it, and the message lands. Replays are rejected.</p></div>
              <div className="card step-card"><h3>Refund</h3><p>Reply to a paid message and the postage goes straight back. Spam costs money, conversations don't.</p></div>
            </div>
            <div className="card table-wrap" style={{ marginTop: "1.5rem" }}>
              <table className="rules">
                <thead><tr><th>Condition</th><th>Result</th></tr></thead>
                <tbody>
                  <tr><td>Sender is blocked</td><td><code>403</code></td></tr>
                  <tr><td>Followed, trusted domain, or approved follower</td><td>accepted free</td></tr>
                  <tr><td>Valid payment for at least the current price</td><td>settled, accepted paid</td></tr>
                  <tr><td>Payment invalid, replayed or too small</td><td><code>402</code> with a reason</td></tr>
                  <tr><td>Otherwise</td><td><code>402</code> with requirements</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container">
          <span>MIT licensed. An experiment: testnet only, not audited.</span>
          <span>
            <a href={REPO}>GitHub</a> · <a href={`${import.meta.env.VITE_PLAYGROUND_URL}/healthz`}>Playground status</a>
          </span>
        </div>
      </footer>
    </>
  );
}
