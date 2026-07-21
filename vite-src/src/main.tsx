import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as Neutralino from "@neutralinojs/lib";
import App from "./App";
import "./index.css";

// Server startup is handled outside of Neutralino entirely now — see
// Beacon.ps1 (dev/prod launcher) — rather than relying on Neutralino's
// os.spawnProcess API, which has proven unreliable to get right blind.
try {
  Neutralino.init();
} catch (err) {
  console.warn("Neutralino.init() failed — running in browser-only mode.", err);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
