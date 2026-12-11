import { useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { createTunnel } from "../api";
import { Button } from "../components/ui";
import { useToast } from "../components/Toasts";
import { useTunnels } from "../state/tunnels";

const COMMON_PORTS = [3000, 5173, 8080, 4200, 8000, 5000];

export default function NewTunnelView({
  onCreated,
}: {
  onCreated: (id: string) => void;
}) {
  const { toast } = useToast();
  const { upsert, setup } = useTunnels();
  const waiting = setup !== null && setup.state !== "ready";
  const [port, setPort] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shake, setShake] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  async function start(raw: string) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      setError("Enter a port between 1 and 65535, like 3000.");
      setShake(true);
      setTimeout(() => setShake(false), 400);
      input.current?.focus();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const tunnel = await createTunnel(n);
      upsert(tunnel);
      onCreated(tunnel.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't start the tunnel";
      setError(message);
      toast(message, "error");
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 animate-view-in items-center justify-center overflow-y-auto px-8 py-10">
      <div className="w-full max-w-[460px]">
        <h1 className="text-xl font-semibold tracking-tight text-hi">
          Share a local port
        </h1>
        <p className="mt-1.5 text-base text-dim">
          Start your app first, then enter the port it listens on. Beacon gives
          it a public https link through Cloudflare. No account needed.
        </p>

        {waiting && (
          <p
            className={`mt-4 rounded border px-3 py-2 text-sm ${
              setup.state === "error"
                ? "border-bad/30 bg-bad/10 text-bad"
                : "border-lamp/30 bg-lamp/10 text-hi"
            }`}
            role="status"
          >
            {setup.state === "error"
              ? "Beacon couldn't download its tunnel component. Check your internet connection. It keeps retrying."
              : `Beacon is downloading its tunnel component${setup.percent != null ? ` (${setup.percent}%)` : ""}. You can start a tunnel as soon as it finishes. This only happens once.`}
          </p>
        )}

        <form
          className="mt-6"
          onSubmit={(e) => {
            e.preventDefault();
            void start(port);
          }}
        >
          <label htmlFor="port" className="mb-1.5 block text-sm font-medium text-hi">
            Port
          </label>
          <div
            className={`flex items-center gap-2 ${shake ? "animate-nudge" : ""}`}
          >
            <div
              className={`flex h-10 flex-1 items-center rounded border bg-inset px-3 font-mono text-[14px] transition-colors focus-within:border-lamp/60 ${
                error ? "border-bad/60" : "border-line-strong"
              }`}
            >
              <span className="select-none text-faint">localhost:</span>
              <input
                id="port"
                ref={input}
                value={port}
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                placeholder="3000"
                onChange={(e) => {
                  setPort(e.target.value.replace(/\D/g, "").slice(0, 5));
                  setError(null);
                }}
                className="h-full min-w-0 flex-1 bg-transparent text-hi placeholder:text-faint focus-visible:outline-none"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting || waiting}
              className="h-10 px-4"
            >
              {submitting ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <ArrowRight size={15} />
              )}
              Start tunnel
            </Button>
          </div>
          {error && (
            <p className="mt-2 text-sm text-bad" role="alert">
              {error}
            </p>
          )}
        </form>

        <div className="mt-6">
          <p className="mb-2 text-xs text-faint">Common ports</p>
          <div className="flex flex-wrap gap-1.5">
            {COMMON_PORTS.map((p) => (
              <button
                key={p}
                disabled={submitting || waiting}
                onClick={() => void start(String(p))}
                className="tabular h-7 rounded border border-line bg-raised px-2.5 font-mono text-[12px] text-dim transition-colors hover:border-line-strong hover:bg-hover hover:text-hi disabled:opacity-50"
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
