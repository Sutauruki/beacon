import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as Neutralino from "@neutralinojs/lib";
import App from "./App";
import "./index.css";
import { startServer, stopServer } from "./serverLauncher";

try {
  Neutralino.init();

  // exitProcessOnClose is false in neutralino.config.json specifically so
  // this handler gets a chance to stop the spawned backend before the app
  // actually exits -- otherwise the server process would be orphaned.
  Neutralino.events.on("windowClose", async () => {
    await stopServer();
    Neutralino.app.exit();
  });

  void startServer();
} catch (err) {
  console.warn("Neutralino.init() failed — running in browser-only mode.", err);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
