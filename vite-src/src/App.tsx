import { useEffect, useState } from "react";
import TunnelList from "./components/TunnelList";
import AnalyticsDetail from "./components/AnalyticsDetail";
import TunnelHistory from "./components/TunnelHistory";
import StoppedTunnelDetail from "./components/StoppedTunnelDetail";
import { useTunnelSocket } from "./useTunnelSocket";

type View =
  | { screen: "list" }
  | { screen: "live"; tunnelId: string }
  | { screen: "history" }
  | { screen: "stopped"; tunnelId: string };

export default function App() {
  const [view, setView] = useState<View>({ screen: "list" });
  const [banner, setBanner] = useState<string | null>(null);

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
