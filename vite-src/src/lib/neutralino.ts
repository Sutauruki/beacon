// Thin, failure-tolerant wrappers around Neutralino's window API.
//
// Every call is wrapped so the same frontend still runs in a plain browser
// (vite dev without `neu run`): there, NL_* globals don't exist, the
// custom title bar isn't rendered, and these helpers quietly do nothing.
import * as Neutralino from "@neutralinojs/lib";
import { stopServer } from "../serverLauncher";

declare const NL_BEACON_FRAMELESS: string | undefined;

/** True when neutralino.config.json runs the window borderless. Set via
 *  globalVariables.BEACON_FRAMELESS -- flip it together with
 *  modes.window.borderless (see PACKAGING.md / neutralino.config.json). */
export const isFrameless: boolean =
  typeof NL_BEACON_FRAMELESS !== "undefined" &&
  NL_BEACON_FRAMELESS === "true";

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

export const minimizeWindow = () =>
  safe(() => Neutralino.window.minimize(), undefined);

export async function toggleMaximize(): Promise<boolean> {
  return safe(async () => {
    if (await Neutralino.window.isMaximized()) {
      await Neutralino.window.unmaximize();
      return false;
    }
    await Neutralino.window.maximize();
    return true;
  }, false);
}

export const isMaximized = () =>
  safe(() => Neutralino.window.isMaximized(), false);

/** Same shutdown path as the native close button (see main.tsx). */
let closing = false;
export async function closeApp(): Promise<void> {
  if (closing) return;
  closing = true;
  // Hide first so the window disappears at once while the backend and its
  // tunnels shut down in the background (a second or two).
  await safe(() => Neutralino.window.hide(), undefined);
  await safe(() => stopServer(), undefined);
  await safe(() => Neutralino.app.exit(), undefined);
}

export const makeDraggable = (elementId: string) =>
  safe(() => Neutralino.window.setDraggableRegion(elementId), undefined);

export const releaseDraggable = (elementId: string) =>
  safe(() => Neutralino.window.unsetDraggableRegion(elementId), undefined);

declare const NL_PORT: string | undefined;

/** Open a URL in the user's default browser. Outside the Neutralino window
 *  (plain browser during development) there is no app to ask, so open a tab. */
export async function openExternal(url: string): Promise<void> {
  if (typeof NL_PORT === "undefined") {
    window.open(url, "_blank", "noopener");
    return;
  }
  try {
    await Neutralino.os.open(url);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}
