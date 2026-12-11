import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  fetchStatus,
  fetchTunnels,
  type CloudflaredStatus,
  type Tunnel,
  type TrafficLog,
} from "../api";
import { useTunnelSocket } from "../useTunnelSocket";
import { useToast } from "../components/Toasts";

type LogListener = (tunnelId: string, log: TrafficLog) => void;

interface TunnelsContextValue {
  tunnels: Tunnel[];
  loaded: boolean;
  /** WebSocket to the local server is currently open */
  connected: boolean;
  /** Tunnel component (cloudflared) state; null until first answer */
  setup: CloudflaredStatus | null;
  refresh: () => Promise<void>;
  upsert: (tunnel: Tunnel) => void;
  subscribeLogs: (fn: LogListener) => () => void;
}

const TunnelsContext = createContext<TunnelsContextValue | null>(null);

export function useTunnels(): TunnelsContextValue {
  const ctx = useContext(TunnelsContext);
  if (!ctx) throw new Error("useTunnels must be used inside <TunnelsProvider>");
  return ctx;
}

/** Subscribe to live request logs for one tunnel. */
export function useLiveLogs(tunnelId: string, onLog: (log: TrafficLog) => void) {
  const { subscribeLogs } = useTunnels();
  const ref = useRef(onLog);
  ref.current = onLog;
  useEffect(
    () =>
      subscribeLogs((id, log) => {
        if (id === tunnelId) ref.current(log);
      }),
    [subscribeLogs, tunnelId],
  );
}

// One WebSocket for the whole app. Before this, every screen opened its own
// connection (App + list + detail = up to three at once).
export function TunnelsProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [setup, setSetup] = useState<CloudflaredStatus | null>(null);
  const listeners = useRef(new Set<LogListener>());

  const refresh = useCallback(async () => {
    try {
      setTunnels(await fetchTunnels());
      setLoaded(true);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const upsert = useCallback((tunnel: Tunnel) => {
    setTunnels((prev) =>
      prev.some((t) => t.id === tunnel.id)
        ? prev.map((t) => (t.id === tunnel.id ? tunnel : t))
        : [...prev, tunnel],
    );
  }, []);

  const subscribeLogs = useCallback((fn: LogListener) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  useEffect(() => {
    void refresh();
    // Safety net only -- the socket delivers changes instantly.
    const poll = setInterval(refresh, 15000);
    return () => clearInterval(poll);
  }, [refresh]);

  // The server starts listening before cloudflared is necessarily in place
  // (it may need a first-time download), so follow its progress until ready.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let next = 2000;
      try {
        const st = await fetchStatus();
        if (cancelled) return;
        setSetup(st);
        if (st.state === "ready") return; // done -- stop polling
        next = st.state === "error" ? 5000 : 1000;
      } catch {
        // server briefly unreachable -- try again
      }
      timer = setTimeout(poll, next);
    }
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  useTunnelSocket({
    onOpen: () => {
      setConnected(true);
      void refresh(); // catch anything missed while disconnected
    },
    onClose: () => setConnected(false),
    onTunnel: upsert,
    onLog: (id, log) => listeners.current.forEach((fn) => fn(id, log)),
    onError: (_id, message) => toast(message, "error"),
  });

  const value = useMemo(
    () => ({ tunnels, loaded, connected, setup, refresh, upsert, subscribeLogs }),
    [tunnels, loaded, connected, setup, refresh, upsert, subscribeLogs],
  );

  return (
    <TunnelsContext.Provider value={value}>{children}</TunnelsContext.Provider>
  );
}
