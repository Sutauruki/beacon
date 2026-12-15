import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LATEST_RELEASE_API, isNewer, parseRelease, type ReleaseInfo } from "../lib/update";

declare const NL_APPVERSION: string | undefined;
declare const NL_OS: string | undefined;
declare const NL_ARCH: string | undefined;

const KEY_AUTO = "beacon.update.auto";
const KEY_LAST = "beacon.update.last";
const KEY_CACHE = "beacon.update.cache";
const KEY_SKIP = "beacon.update.skip";

const FIRST_CHECK_DELAY_MS = 5_000; // let the app finish starting first
const RECHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const MIN_GAP_MS = 60 * 60 * 1000; // never hit GitHub more than once an hour on its own

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage unavailable -- everything still works, just without memory between runs
  }
}

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "uptodate"; checkedAt: number }
  | { kind: "available"; release: ReleaseInfo; checkedAt: number }
  | { kind: "error"; message: string };

export interface UpdatesApi {
  /** null when running outside the installed app (browser / dev) */
  currentVersion: string | null;
  state: UpdateState;
  skippedVersion: string | null;
  autoCheck: boolean;
  /** an update exists and the user hasn't skipped it */
  pending: ReleaseInfo | null;
  setAutoCheck: (on: boolean) => void;
  checkNow: () => Promise<void>;
  skip: (version: string) => void;
  unskip: () => void;
}

function loadCachedRelease(current: string | null): ReleaseInfo | null {
  if (!current) return null;
  try {
    const raw = read(KEY_CACHE);
    if (!raw) return null;
    const cached = JSON.parse(raw) as ReleaseInfo;
    return cached && typeof cached.version === "string" && isNewer(cached.version, current) ? cached : null;
  } catch {
    return null;
  }
}

export function useUpdates(): UpdatesApi {
  const currentVersion = typeof NL_APPVERSION !== "undefined" ? NL_APPVERSION : null;
  const [autoCheck, setAutoCheckState] = useState(() => read(KEY_AUTO) !== "off");
  const [skippedVersion, setSkipped] = useState<string | null>(() => read(KEY_SKIP));
  const [state, setState] = useState<UpdateState>(() => {
    // Remember a known update between runs so the notice shows straight away.
    const cached = loadCachedRelease(currentVersion);
    return cached
      ? { kind: "available", release: cached, checkedAt: Number(read(KEY_LAST)) || Date.now() }
      : { kind: "idle" };
  });
  const inFlight = useRef(false);

  const checkNow = useCallback(async () => {
    if (!currentVersion || inFlight.current) return;
    inFlight.current = true;
    setState({ kind: "checking" });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller.signal,
      });
      if (res.status === 403 || res.status === 429) {
        throw new Error("GitHub is limiting requests right now. Try again in a while.");
      }
      if (res.status === 404) {
        // no published release yet: nothing newer than what's installed
        setState({ kind: "uptodate", checkedAt: Date.now() });
        write(KEY_LAST, String(Date.now()));
        return;
      }
      if (!res.ok) throw new Error(`GitHub answered with status ${res.status}.`);

      const release = parseRelease(
        await res.json(),
        typeof NL_OS !== "undefined" ? NL_OS : "",
        typeof NL_ARCH !== "undefined" ? NL_ARCH : undefined,
      );
      const now = Date.now();
      write(KEY_LAST, String(now));
      if (release && isNewer(release.version, currentVersion)) {
        write(KEY_CACHE, JSON.stringify(release));
        setState({ kind: "available", release, checkedAt: now });
      } else {
        write(KEY_CACHE, null);
        setState({ kind: "uptodate", checkedAt: now });
      }
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      const network = err instanceof TypeError;
      setState({
        kind: "error",
        message:
          aborted || network
            ? "Couldn't reach GitHub. Check your internet connection."
            : err instanceof Error
              ? err.message
              : "Couldn't check for updates.",
      });
    } finally {
      clearTimeout(timer);
      inFlight.current = false;
    }
  }, [currentVersion]);

  // Automatic checks: shortly after start, then every few hours while open.
  useEffect(() => {
    if (!currentVersion || !autoCheck) return;
    const maybeCheck = () => {
      const last = Number(read(KEY_LAST)) || 0;
      if (Date.now() - last >= MIN_GAP_MS) void checkNow();
    };
    const first = setTimeout(maybeCheck, FIRST_CHECK_DELAY_MS);
    const every = setInterval(maybeCheck, RECHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [currentVersion, autoCheck, checkNow]);

  const setAutoCheck = useCallback((on: boolean) => {
    setAutoCheckState(on);
    write(KEY_AUTO, on ? null : "off");
  }, []);

  const skip = useCallback((version: string) => {
    setSkipped(version);
    write(KEY_SKIP, version);
  }, []);
  const unskip = useCallback(() => {
    setSkipped(null);
    write(KEY_SKIP, null);
  }, []);

  const pending = useMemo(
    () => (state.kind === "available" && state.release.version !== skippedVersion ? state.release : null),
    [state, skippedVersion],
  );

  return { currentVersion, state, skippedVersion, autoCheck, pending, setAutoCheck, checkNow, skip, unskip };
}
