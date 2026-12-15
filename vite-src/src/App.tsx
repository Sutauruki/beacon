import { useCallback, useEffect, useRef, useState } from "react";
import { WifiOff } from "lucide-react";
import { API_BASE } from "./api";
import TitleBar from "./components/TitleBar";
import Sidebar from "./components/Sidebar";
import StatusBar from "./components/StatusBar";
import { SetupError, StartingSplash } from "./components/Splash";
import { ToastProvider } from "./components/Toasts";
import { TunnelsProvider, useTunnels } from "./state/tunnels";
import NewTunnelView from "./views/NewTunnelView";
import LiveTunnelView from "./views/LiveTunnelView";
import StoppedTunnelView from "./views/StoppedTunnelView";
import HistoryView from "./views/HistoryView";
import AboutDialog from "./components/AboutDialog";
import { useUpdates } from "./state/updates";

type Selection =
  | { kind: "new" }
  | { kind: "tunnel"; id: string; fromHistory?: boolean }
  | { kind: "history" };

export default function App() {
  // Never auto-dismisses: if the backend couldn't be launched at all
  // (broken install, antivirus quarantine...) nothing else will work.
  const [setupError, setSetupError] = useState<string | null>(null);
  // Cold start isn't instant (node boots, runs migrations, checks
  // cloudflared), so poll until the backend answers and show a proper
  // "starting" screen meanwhile instead of a wall of failed fetches.
  const [serverReady, setServerReady] = useState(false);
  const [startupMs, setStartupMs] = useState(0);

  useEffect(() => {
    function handleLaunchError(e: Event) {
      setSetupError((e as CustomEvent<string>).detail);
    }
    window.addEventListener("beacon:launch-error", handleLaunchError);
    return () => window.removeEventListener("beacon:launch-error", handleLaunchError);
  }, []);

  // If the backend process dies before it ever answered, say why instead of
  // leaving the user on "Starting" forever.
  const serverReadyRef = useRef(false);
  serverReadyRef.current = serverReady;
  useEffect(() => {
    function handleBackendExit(e: Event) {
      if (serverReadyRef.current) return; // died later: the status bar covers that
      const { code, output } = (e as CustomEvent<{ code: string; output: string }>).detail;
      const hint = /EADDRINUSE/.test(output)
        ? "Port 4000 is already in use by another program, possibly an older Beacon that is still running. Close it (or restart your PC) and open Beacon again."
        : /Cannot find module|MODULE_NOT_FOUND|better_sqlite3|NODE_MODULE_VERSION/.test(output)
          ? "Part of Beacon's files are missing or damaged. Reinstall Beacon, or run bootstrap.ps1 from the install folder."
          : "";
      setSetupError(
        [
          `Beacon's background service stopped while starting (exit code ${code}).`,
          hint,
          output && `Details:\n${output}`,
          "Log file: %LOCALAPPDATA%\\Beacon\\logs\\server.log",
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
    }
    window.addEventListener("beacon:backend-exited", handleBackendExit);
    return () => window.removeEventListener("beacon:backend-exited", handleBackendExit);
  }, []);

  useEffect(() => {
    if (setupError) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const startedAt = Date.now();

    async function probe() {
      if (cancelled) return;
      try {
        const res = await fetch(`${API_BASE}/tunnels`);
        if (res.ok) {
          setServerReady(true);
          return;
        }
      } catch {
        // not up yet -- expected during cold start
      }
      setStartupMs(Date.now() - startedAt);
      timer = setTimeout(probe, 500);
    }

    void probe();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [setupError]);

  return (
    <ToastProvider>
      <div className="flex h-full flex-col">
        <TitleBar />
        {setupError ? (
          <>
            <SetupError message={setupError} />
            <StatusBar connected={false} activeCount={0} ready={false} />
          </>
        ) : !serverReady ? (
          <>
            <StartingSplash elapsedMs={startupMs} />
            <StatusBar connected={false} activeCount={0} ready={false} />
          </>
        ) : (
          <TunnelsProvider>
            <Main />
          </TunnelsProvider>
        )}
      </div>
    </ToastProvider>
  );
}

function Main() {
  const { tunnels, loaded, connected, setup } = useTunnels();
  const [sel, setSel] = useState<Selection>({ kind: "new" });
  const [offline, setOffline] = useState(!navigator.onLine);
  const update = useUpdates();
  const [aboutOpen, setAboutOpen] = useState(false);
  const initialised = useRef(false);

  const active = tunnels
    .filter((t) => t.status === "live" || t.status === "starting")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const past = tunnels.filter((t) => t.status === "stopped" || t.status === "down");

  // First load: open the first running tunnel, if there is one.
  useEffect(() => {
    if (!loaded || initialised.current) return;
    initialised.current = true;
    if (active.length > 0) setSel({ kind: "tunnel", id: active[0].id });
  }, [loaded, active]);

  useEffect(() => {
    const off = () => setOffline(true);
    const on = () => setOffline(false);
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => {
      window.removeEventListener("offline", off);
      window.removeEventListener("online", on);
    };
  }, []);

  const select = useCallback((id: string) => setSel({ kind: "tunnel", id }), []);

  // Keyboard: Ctrl+N new tunnel, Ctrl+1..9 jump to a running tunnel
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        setSel({ kind: "new" });
      } else if (/^[1-9]$/.test(e.key)) {
        const t = active[Number(e.key) - 1];
        if (t) {
          e.preventDefault();
          select(t.id);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, select]);

  const selTunnel = sel.kind === "tunnel" ? tunnels.find((t) => t.id === sel.id) : undefined;

  let view;
  if (!loaded) {
    view = <div className="flex-1" />;
  } else if (sel.kind === "history") {
    view = <HistoryView past={past} onSelect={(id) => setSel({ kind: "tunnel", id, fromHistory: true })} />;
  } else if (selTunnel && (selTunnel.status === "live" || selTunnel.status === "starting")) {
    view = <LiveTunnelView key={selTunnel.id} tunnel={selTunnel} />;
  } else if (selTunnel && sel.kind === "tunnel") {
    view = (
      <StoppedTunnelView
        key={selTunnel.id}
        tunnel={selTunnel}
        onBack={sel.fromHistory ? () => setSel({ kind: "history" }) : undefined}
        onRestarted={select}
      />
    );
  } else {
    view = <NewTunnelView onCreated={select} />;
  }

  return (
    <>
      {offline && (
        <div className="flex h-8 flex-none items-center justify-center gap-2 border-b border-warn/30 bg-warn/10 text-sm text-warn">
          <WifiOff size={14} />
          You're offline. Tunnels need an internet connection.
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <Sidebar
          active={active}
          pastCount={past.length}
          selectedId={sel.kind === "tunnel" && !sel.fromHistory ? sel.id : null}
          newSelected={sel.kind === "new" || (loaded && sel.kind === "tunnel" && !selTunnel)}
          historySelected={sel.kind === "history" || (sel.kind === "tunnel" && !!sel.fromHistory)}
          onNew={() => setSel({ kind: "new" })}
          onSelect={select}
          onHistory={() => setSel({ kind: "history" })}
        />
        <main className="flex min-w-0 flex-1 flex-col bg-canvas">{view}</main>
      </div>
      <StatusBar
        connected={connected}
        activeCount={active.length}
        ready
        setup={setup}
        updateAvailable={update.pending}
        onOpenAbout={() => setAboutOpen(true)}
      />
      {aboutOpen && <AboutDialog update={update} onClose={() => setAboutOpen(false)} />}
    </>
  );
}
