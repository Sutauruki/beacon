import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Eye, EyeOff, Loader2, RotateCw, X } from "lucide-react";
import {
  fetchRequestDetails,
  replayRequest,
  type DetailsSide,
  type RequestDetails,
  type TrafficLog,
  type Tunnel,
} from "../api";
import { Button } from "./ui";
import { useToast } from "./Toasts";
import { buildCurl, isSensitiveHeader } from "../lib/curl";
import { clockTime, formatBytes, formatMs, statusClass } from "../lib/format";

const STATUS_TEXT = {
  ok: "text-ok",
  info: "text-info",
  warn: "text-warn",
  bad: "text-bad",
} as const;

type Tab = "request" | "response";

/** Slide-over with the headers and body of one request, plus Replay and Copy as cURL. */
export default function RequestDetailPanel({
  tunnel,
  log,
  canReplay,
  onClose,
}: {
  tunnel: Tunnel;
  log: TrafficLog;
  /** the tunnel is running, so there is something to replay to */
  canReplay: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [details, setDetails] = useState<RequestDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("request");
  const [reveal, setReveal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [replayed, setReplayed] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setError(null);
    setReplayed(null);
    setTab("request");
    fetchRequestDetails(tunnel.id, log.id)
      .then((d) => !cancelled && setDetails(d))
      .catch(
        (e) =>
          !cancelled &&
          setError(
            e instanceof Error ? e.message : "Couldn't load the details",
          ),
      );
    return () => {
      cancelled = true;
    };
  }, [tunnel.id, log.id]);

  const curl = useMemo(
    () =>
      details
        ? buildCurl({
            method: log.method,
            url: `http://localhost:${tunnel.localPort}${log.path}`,
            headers: details.request.headers,
            body: details.request.body,
          })
        : null,
    [details, log.method, log.path, tunnel.localPort],
  );

  function copyCurl() {
    if (!curl) return;
    void navigator.clipboard.writeText(curl);
    setCopied(true);
    toast("cURL command copied");
    setTimeout(() => setCopied(false), 1800);
  }

  async function replay() {
    setReplaying(true);
    try {
      const r = await replayRequest(tunnel.id, log.id);
      const message = `Replayed: ${r.statusCode} in ${formatMs(r.responseTimeMs)}`;
      setReplayed(message);
      toast(message);
    } catch (e) {
      toast(
        e instanceof Error ? e.message : "Couldn't replay the request",
        "error",
      );
    } finally {
      setReplaying(false);
    }
  }

  const side = details ? details[tab] : null;
  const hasSensitive = side
    ? Object.keys(side.headers).some(isSensitiveHeader)
    : false;

  return (
    <aside
      aria-label="Request details"
      className="absolute inset-y-0 right-0 z-20 flex w-[min(540px,94%)] animate-view-in flex-col border-l border-line-strong bg-canvas shadow-[-12px_0_32px_rgb(0_0_0/0.35)]"
    >
      <div className="flex-none border-b border-line px-4 pb-3 pt-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 font-mono text-[13px]">
              <span className="font-semibold text-dim">{log.method}</span>
              <span className="selectable truncate text-hi" title={log.path}>
                {log.path}
              </span>
            </div>
            <div className="tabular mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-dim">
              <span
                className={`font-semibold ${STATUS_TEXT[statusClass(log.statusCode)]}`}
              >
                {log.statusCode}
              </span>
              <span>{formatMs(log.responseTimeMs)}</span>
              <span>{clockTime(log.timestamp)}</span>
              {(log.visitorCountry || log.visitorIp) && (
                <span className="selectable">
                  {log.visitorCountry ? `${log.visitorCountry} · ` : ""}
                  {log.visitorIp}
                </span>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close details"
            title="Close (Esc)"
            className="rounded p-1 text-faint transition-colors hover:bg-hover hover:text-hi"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            onClick={copyCurl}
            disabled={!curl}
            className="h-7 px-2.5 text-sm"
            title="Copy as a cURL command that targets your local app"
          >
            {copied ? (
              <Check size={13} className="text-ok" />
            ) : (
              <Copy size={13} />
            )}
            Copy as cURL
          </Button>
          <Button
            onClick={() => void replay()}
            disabled={!canReplay || replaying || !details}
            className="h-7 px-2.5 text-sm"
            title={
              canReplay
                ? "Send this request to your app again"
                : "Replay is only available while the tunnel is running"
            }
          >
            {replaying ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RotateCw size={13} />
            )}
            Replay
          </Button>
          {replayed && (
            <span className="tabular text-xs text-dim">{replayed}</span>
          )}
        </div>
      </div>

      <div
        className="flex flex-none gap-4 border-b border-line px-4"
        role="tablist"
      >
        {(["request", "response"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 py-2 text-base capitalize transition-colors ${
              tab === t
                ? "border-lamp text-hi"
                : "border-transparent text-dim hover:text-hi"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {error ? (
          <p className="text-sm text-dim">{error}</p>
        ) : !side ? (
          <p className="flex items-center gap-2 text-sm text-dim">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </p>
        ) : (
          <SideView
            side={side}
            reveal={reveal}
            hasSensitive={hasSensitive}
            onToggleReveal={() => setReveal((r) => !r)}
          />
        )}
      </div>
    </aside>
  );
}

function SideView({
  side,
  reveal,
  hasSensitive,
  onToggleReveal,
}: {
  side: DetailsSide;
  reveal: boolean;
  hasSensitive: boolean;
  onToggleReveal: () => void;
}) {
  const headers = Object.entries(side.headers);
  const contentType = (() => {
    const raw = Object.entries(side.headers).find(
      ([k]) => k.toLowerCase() === "content-type",
    )?.[1];
    return Array.isArray(raw) ? raw[0] : raw;
  })();

  const pretty = useMemo(() => {
    if (side.body === null) return null;
    try {
      return JSON.stringify(JSON.parse(side.body), null, 2);
    } catch {
      return side.body;
    }
  }, [side.body]);

  return (
    <div className="space-y-5">
      <section>
        <div className="mb-1.5 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-hi">
            Headers{" "}
            <span className="font-normal text-faint">({headers.length})</span>
          </h3>
          {hasSensitive && (
            <button
              onClick={onToggleReveal}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-dim transition-colors hover:bg-hover hover:text-hi"
            >
              {reveal ? <EyeOff size={12} /> : <Eye size={12} />}
              {reveal ? "Hide sensitive values" : "Show sensitive values"}
            </button>
          )}
        </div>
        {headers.length === 0 ? (
          <p className="text-sm text-faint">No headers.</p>
        ) : (
          <dl className="selectable grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-[12px]">
            {headers.map(([name, value]) => {
              const text = Array.isArray(value) ? value.join(", ") : value;
              const hidden = !reveal && isSensitiveHeader(name);
              return (
                <div key={name} className="contents">
                  <dt className="break-words text-dim">{name}</dt>
                  <dd className="break-all text-hi">
                    {hidden ? "••••••••" : text}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>

      <section>
        <div className="mb-1.5 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-hi">
            Body{" "}
            {side.bodySize > 0 && (
              <span className="font-normal text-faint">
                ({contentType ? `${contentType.split(";")[0]} · ` : ""}
                {formatBytes(side.bodySize)})
              </span>
            )}
          </h3>
          {pretty !== null && (
            <button
              onClick={() =>
                void navigator.clipboard.writeText(side.body ?? "")
              }
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-dim transition-colors hover:bg-hover hover:text-hi"
            >
              <Copy size={12} />
              Copy body
            </button>
          )}
        </div>
        {side.bodySize === 0 ? (
          <p className="text-sm text-faint">No body.</p>
        ) : pretty === null ? (
          <p className="rounded border border-line bg-inset px-3 py-2 text-sm text-dim">
            Not shown: this isn't text Beacon stores (binary, images, scripts
            and the like). Size: {formatBytes(side.bodySize)}.
          </p>
        ) : (
          <>
            <pre className="selectable max-h-[55vh] overflow-auto whitespace-pre-wrap break-all rounded border border-line bg-inset px-3 py-2 font-mono text-[12px] leading-[18px] text-hi">
              {pretty}
            </pre>
            {side.bodyTruncated && (
              <p className="mt-1.5 text-xs text-warn">
                Only the first part is shown and stored (
                {formatBytes(side.bodySize)} in total).
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
