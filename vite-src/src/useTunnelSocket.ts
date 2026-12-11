import { useEffect, useRef } from "react";
import type { Tunnel, TrafficLog } from "./api";
import { WS_BASE } from "./api";

type WsMessage =
  | { type: "tunnel"; tunnel: Tunnel }
  | { type: "log"; tunnelId: string; log: TrafficLog }
  | { type: "tunnel-error"; tunnelId: string; message: string };

interface Handlers {
  onTunnel?: (tunnel: Tunnel) => void;
  onLog?: (tunnelId: string, log: TrafficLog) => void;
  onError?: (tunnelId: string, message: string) => void;
  onOpen?: () => void;
  onClose?: () => void;
}

export function useTunnelSocket(handlers: Handlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers; // always call the latest handlers without re-opening the socket

  useEffect(() => {
    let socket: WebSocket;
    let reconnectTimer: ReturnType<typeof setTimeout>;

    function connect() {
      socket = new WebSocket(`${WS_BASE}/ws`);

      socket.onopen = () => handlersRef.current.onOpen?.();

      socket.onmessage = (event) => {
        try {
          const msg: WsMessage = JSON.parse(event.data);
          if (msg.type === "tunnel") handlersRef.current.onTunnel?.(msg.tunnel);
          if (msg.type === "log")
            handlersRef.current.onLog?.(msg.tunnelId, msg.log);
          if (msg.type === "tunnel-error")
            handlersRef.current.onError?.(msg.tunnelId, msg.message);
        } catch (err) {
          console.error("Failed to parse WS message:", err);
        }
      };

      // If the connection drops (server restart, network blip), retry —
      // this matters a lot during dev since the server restarts often.
      socket.onclose = () => {
        handlersRef.current.onClose?.();
        reconnectTimer = setTimeout(connect, 2000);
      };
    }

    connect();

    return () => {
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);
}
