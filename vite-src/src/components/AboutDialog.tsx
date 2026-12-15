import { useEffect } from "react";
import { AlertCircle, CheckCircle2, Download, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { BeaconMark, Button } from "./ui";
import { useToast } from "./Toasts";
import { openExternal } from "../lib/neutralino";
import { REPO_URL, notesToBlocks, type ReleaseInfo } from "../lib/update";
import { formatBytes, timeAgo } from "../lib/format";
import type { UpdatesApi } from "../state/updates";

declare const NL_APPVERSION: string | undefined;

/** Version, build and update status. Opened from the status bar. */
export default function AboutDialog({ update, onClose }: { update: UpdatesApi; onClose: () => void }) {
  const { toast } = useToast();
  const version = typeof NL_APPVERSION !== "undefined" ? NL_APPVERSION : null;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  function download(release: ReleaseInfo) {
    void openExternal(release.downloadUrl ?? release.pageUrl);
    toast(
      release.downloadUrl
        ? "Download started in your browser. When it finishes, run the installer; it updates Beacon in place."
        : "Opened the release page. Download the installer there.",
    );
  }

  const { state } = update;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="About Beacon"
        className="flex max-h-full w-[520px] animate-view-in flex-col overflow-hidden rounded-lg border border-line-strong bg-raised shadow-[0_16px_48px_rgb(0_0_0/0.5)]"
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <BeaconMark size={26} />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold tracking-tight text-hi">Beacon</h2>
            <p className="tabular text-sm text-dim">
              {version ? `Version ${version}` : "Development build"}
              {typeof __BUILD_ID__ !== "undefined" && __BUILD_ID__ !== "dev" ? ` (${__BUILD_ID__})` : ""}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {update.currentVersion === null ? (
            <p className="text-sm text-dim">Update checks only run in the installed app.</p>
          ) : state.kind === "checking" ? (
            <p className="flex items-center gap-2 text-sm text-dim">
              <Loader2 size={14} className="animate-spin" /> Checking for updates…
            </p>
          ) : state.kind === "available" ? (
            <Available
              release={state.release}
              currentVersion={update.currentVersion}
              skipped={update.skippedVersion === state.release.version}
              onDownload={() => download(state.release)}
              onSkip={() => {
                update.skip(state.release.version);
                onClose();
              }}
              onUnskip={update.unskip}
            />
          ) : state.kind === "error" ? (
            <p className="flex items-start gap-2 text-sm text-bad" role="alert">
              <AlertCircle size={15} className="mt-0.5 flex-none" /> {state.message}
            </p>
          ) : state.kind === "uptodate" ? (
            <p className="flex items-center gap-2 text-sm text-hi">
              <CheckCircle2 size={15} className="flex-none text-ok" />
              You're up to date.
              <span className="text-faint">Checked {timeAgo(new Date(state.checkedAt).toISOString())}.</span>
            </p>
          ) : (
            <p className="text-sm text-dim">Check whether a newer version is available.</p>
          )}
        </div>

        <div className="flex flex-none items-center gap-3 border-t border-line bg-side/60 px-5 py-3">
          <label className="flex flex-1 cursor-pointer items-center gap-2 text-sm text-dim">
            <input
              type="checkbox"
              checked={update.autoCheck}
              onChange={(e) => update.setAutoCheck(e.target.checked)}
              className="h-3.5 w-3.5 accent-[rgb(var(--lamp))]"
            />
            Check for updates automatically
          </label>
          <Button
            className="h-7 px-2.5 text-sm"
            disabled={update.currentVersion === null || state.kind === "checking"}
            onClick={() => void update.checkNow()}
          >
            <RefreshCw size={13} />
            Check now
          </Button>
          <Button variant="ghost" className="h-7 px-2 text-sm" onClick={() => void openExternal(REPO_URL)} title="Open Beacon on GitHub">
            <ExternalLink size={13} />
            GitHub
          </Button>
          <Button variant="ghost" className="h-7 px-2 text-sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

function Available({
  release,
  currentVersion,
  skipped,
  onDownload,
  onSkip,
  onUnskip,
}: {
  release: ReleaseInfo;
  currentVersion: string;
  skipped: boolean;
  onDownload: () => void;
  onSkip: () => void;
  onUnskip: () => void;
}) {
  const notes = notesToBlocks(release.notes);
  return (
    <div>
      <p className="text-base font-semibold text-hi">Beacon {release.version} is available</p>
      <p className="mt-0.5 text-sm text-dim">
        You have {currentVersion}.{release.publishedAt && ` Released ${timeAgo(release.publishedAt)}.`}
        {skipped && " You chose to skip this version."}
      </p>

      {notes.length > 0 && (
        <div className="selectable mt-3 max-h-[220px] space-y-1 overflow-y-auto rounded border border-line bg-inset px-3 py-2.5 text-sm">
          {notes.map((b, i) =>
            b.kind === "heading" ? (
              <p key={i} className="pt-1 font-semibold text-hi first:pt-0">{b.text}</p>
            ) : b.kind === "bullet" ? (
              <p key={i} className="flex gap-2 text-dim">
                <span className="text-faint">•</span>
                <span>{b.text}</span>
              </p>
            ) : (
              <p key={i} className="text-dim">{b.text}</p>
            ),
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={onDownload}>
          <Download size={14} />
          {release.downloadUrl
            ? `Download${release.downloadSize ? ` (${formatBytes(release.downloadSize)})` : ""}`
            : "Open the release page"}
        </Button>
        {release.downloadUrl && (
          <Button variant="ghost" onClick={() => void openExternal(release.pageUrl)}>
            <ExternalLink size={14} />
            Release page
          </Button>
        )}
        <span className="flex-1" />
        {skipped ? (
          <Button variant="ghost" onClick={onUnskip}>Remind me again</Button>
        ) : (
          <Button variant="ghost" onClick={onSkip}>Skip this version</Button>
        )}
      </div>
      <p className="mt-3 text-xs text-faint">
        The installer updates Beacon in place: it stops the running copy first and keeps your history and settings.
      </p>
    </div>
  );
}
