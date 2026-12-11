import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as Neutralino from "@neutralinojs/lib";
import "@fontsource-variable/jetbrains-mono"; // bundled -- works offline
import App from "./App";
import "./index.css";
import { startServer } from "./serverLauncher";
import { closeApp } from "./lib/neutralino";

try {
  Neutralino.init();

  // exitProcessOnClose is false in neutralino.config.json specifically so
  // this handler gets a chance to stop the spawned backend before the app
  // actually exits -- otherwise the server process would be orphaned.
  // (The custom title bar's close button goes through the same path.)
  Neutralino.events.on("windowClose", () => void closeApp());

  void startServer();
} catch (err) {
  console.warn("Neutralino.init() failed — running in browser-only mode.", err);
}

// Make the webview behave like an app, not a page. Right-click menus only
// where there's text to copy; no browser zoom; no reload in packaged builds
// (a reload would re-run startServer() and spawn a second backend).
document.addEventListener("contextmenu", (e) => {
  if (!(e.target as HTMLElement).closest("input, textarea, .selectable")) {
    e.preventDefault();
  }
});
window.addEventListener(
  "wheel",
  (e) => {
    if (e.ctrlKey) e.preventDefault();
  },
  { passive: false },
);
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && ["+", "-", "=", "0"].includes(e.key)) e.preventDefault();
  if (
    import.meta.env.PROD &&
    (e.key === "F5" || e.key === "F12" || (e.ctrlKey && e.key.toLowerCase() === "r"))
  ) {
    e.preventDefault();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
