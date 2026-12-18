import * as React from "react";
import * as ReactDOM from "react-dom/client";
import { App } from "./App";
import { client } from "@pub402/api/client";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles/main.scss";

client.setConfig({ baseUrl: import.meta.env.VITE_PLAYGROUND_URL ?? "http://localhost:8080" });

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
