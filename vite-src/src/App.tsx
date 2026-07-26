import { useEffect, useState } from "react";
import TunnelList from "./components/TunnelList";
import AnalyticsDetail from "./components/AnalyticsDetail";
import TunnelHistory from "./components/TunnelHistory";
import StoppedTunnelDetail from "./components/StoppedTunnelDetail";
import { useTunnelSocket } from "./useTunnelSocket";
import { API_BASE } from "./api";

type View =
  | { screen: "list" }
  | { screen: "live"; tunnelId: string }
  | { screen: "history" }
  | { screen: "stopped"; tunnelId: string };

export default function App() {
  const [view, setView] = useState<View>({ screen: "list" });
  const [banner, setBanner] = useState<string | null>(null);
  // Separate from `banner` on purpose: this one never auto-dismisses.
  // If startServer() couldn't launch the backend at all (broken slim
  // install, antivirus quarantine, etc.), nothing in the app will work
  // until that's fixed, so this shouldn't disappear after 5 seconds like
  // a transient WS blip does.
  const [setupError, setSetupError] = useState<string | null>(null);

  // Cold start isn't instant: node.exe has to boot, load better-sqlite3,
  // run migrations, check/spawn cloudflared, THEN start listening. That
  // gap used to be invisible -- the dashboard rendered immediately,
  // hammered a dead backend with fetches, and looked broken. Poll until
  // the backend actually answers, and show a real "starting up" screen
  // in the meantime instead of a wall of console errors under a blank UI.
  const [serverReady, setServerReady] = useState(false);
  const [startupMs, setStartupMs] = useState(0);

  useEffect(() => {
    function handleLaunchError(e: Event) {
      setSetupError((e as CustomEvent<string>).detail);
    }
    window.addEventListener("beacon:launch-error", handleLaunchError);
    return () =>
      window.removeEventListener("beacon:launch-error", handleLaunchError);
  }, []);

  useEffect(() => {
    if (setupError) return; // already known broken, no point polling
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
        // Not up yet -- expected during cold start, keep polling.
      }
      setStartupMs(Date.now() - startedAt);
      timer = setTimeout(probe, 500);
    }

    probe();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [setupError]);

  useTunnelSocket({
    onError: (_id, message) => {
      setBanner(message);
      setTimeout(() => setBanner(null), 5000);
    },
  });

  // Instant local signal — doesn't replace the backend's authoritative
  // detection (that catches cloudflared actually failing to reach
  // Cloudflare), but gives immediate feedback the moment the OS reports
  // the network is down, without waiting on a tunnel attempt at all.
  useEffect(() => {
    function handleOffline() {
      setBanner("You're offline — check your internet connection.");
    }
    function handleOnline() {
      setBanner(null);
    }
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  if (setupError) {
    return (
      <div className="min-h-screen flex items-center justify-center px-lg">
        <div className="max-w-md text-center">
          <p className="font-headline-sm text-headline-sm text-on-surface mb-sm">
            Beacon couldn't start
          </p>
          <p className="font-body-sm text-on-surface-variant">{setupError}</p>
        </div>
      </div>
    );
  }

  if (!serverReady) {
    return (
      <div className="min-h-screen flex items-center justify-center px-lg">
        <div className="max-w-md text-center">
          <p className="font-headline-sm text-headline-sm text-on-surface mb-sm">
            Starting Beacon…
          </p>
          <p className="font-body-sm text-on-surface-variant">
            {startupMs < 8000
              ? "Getting the local server up and running."
              : startupMs < 20000
                ? "Still starting up — this can take a few extra seconds on first launch."
                : "This is taking longer than usual. If it doesn't finish soon, check the server logs or try restarting Beacon."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <header className="bg-surface border-b border-outline-variant z-50 sticky top-0">
        <div className="flex justify-between items-center w-full px-lg max-w-container-max mx-auto h-14">
          <div className="flex items-center gap-xl">
            <span className="font-display text-2xl font-bold text-on-surface tracking-tight">
              Beacon
            </span>
            <nav className="flex items-center gap-lg">
              <a
                className={`font-headline-sm text-headline-sm pb-1 transition-colors ${
                  view.screen === "list"
                    ? "text-primary border-b-2 border-primary"
                    : "text-on-surface-variant hover:bg-surface-container-high px-2 py-1 rounded"
                }`}
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setView({ screen: "list" });
                }}
              >
                Tunnels
              </a>
            </nav>
          </div>
        </div>
      </header>

      {/* Distraction-free offline/error banner — thin, auto-dismissing, no modal */}
      {banner && (
        <div className="bg-error-container/20 border-b border-error/30 text-error text-center py-2 font-body-sm banner-in">
          {banner}
        </div>
      )}

      {view.screen === "list" && (
        <TunnelList
          onSelectTunnel={(id) => setView({ screen: "live", tunnelId: id })}
          onViewHistory={() => setView({ screen: "history" })}
        />
      )}

      {view.screen === "live" && (
        <AnalyticsDetail
          tunnelId={view.tunnelId}
          onBack={() => setView({ screen: "list" })}
        />
      )}

      {view.screen === "history" && (
        <TunnelHistory
          onSelectTunnel={(id) => setView({ screen: "stopped", tunnelId: id })}
          onBack={() => setView({ screen: "list" })}
        />
      )}

      {view.screen === "stopped" && (
        <StoppedTunnelDetail
          tunnelId={view.tunnelId}
          onBack={() => setView({ screen: "history" })}
          onRestarted={(newId) => setView({ screen: "live", tunnelId: newId })}
        />
      )}
    </>
  );
}
