// Update checking against GitHub Releases. Pure functions only (no React), so
// they can be tested on their own.

export const REPO = "Sutauruki/beacon";
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
export const REPO_URL = `https://github.com/${REPO}`;

export interface ReleaseInfo {
  version: string; // "1.2.0"
  tag: string; // "v1.2.0"
  name: string;
  notes: string;
  pageUrl: string;
  publishedAt: string;
  /** installer for this OS, when the release has one */
  downloadUrl: string | null;
  downloadName: string | null;
  downloadSize: number | null;
}

interface ParsedVersion {
  nums: [number, number, number];
  pre: string | null;
}

export function parseVersion(raw: string): ParsedVersion | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
}

/** -1 if a < b, 0 if equal (or either isn't a version), 1 if a > b. A pre-release sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] < pb.nums[i] ? -1 : 1;
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

export function isNewer(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

/** The installer to offer for this OS: the .exe on Windows, the .deb (matching the CPU) on Linux. */
export function pickInstaller(
  assets: GitHubAsset[],
  os: string,
  arch: string | undefined,
): GitHubAsset | null {
  const usable = assets.filter((a) => a.name && a.browser_download_url);
  if (os === "Windows") {
    return usable.find((a) => /^Beacon-Setup-.*\.exe$/i.test(a.name as string)) ?? null;
  }
  if (os === "Linux") {
    const debs = usable.filter((a) => /\.deb$/i.test(a.name as string));
    const token = arch === "arm64" ? "arm64" : "amd64";
    return debs.find((a) => (a.name as string).includes(token)) ?? debs[0] ?? null;
  }
  return null;
}

/** Turns GitHub's JSON into what the UI needs; null if it isn't a usable release. */
export function parseRelease(
  json: unknown,
  os: string,
  arch: string | undefined,
): ReleaseInfo | null {
  if (!json || typeof json !== "object") return null;
  const r = json as Record<string, unknown>;
  const tag = typeof r.tag_name === "string" ? r.tag_name : "";
  const parsed = parseVersion(tag);
  if (!parsed) return null;
  if (r.draft === true || r.prerelease === true) return null;

  const installer = pickInstaller(Array.isArray(r.assets) ? (r.assets as GitHubAsset[]) : [], os, arch);
  return {
    version: tag.replace(/^v/, ""),
    tag,
    name: typeof r.name === "string" && r.name ? r.name : tag,
    notes: typeof r.body === "string" ? r.body : "",
    pageUrl: typeof r.html_url === "string" ? r.html_url : `${REPO_URL}/releases/tag/${tag}`,
    publishedAt: typeof r.published_at === "string" ? r.published_at : "",
    downloadUrl: installer?.browser_download_url ?? null,
    downloadName: installer?.name ?? null,
    downloadSize: typeof installer?.size === "number" ? installer.size : null,
  };
}

// ── Release notes: GitHub markdown -> a few plain blocks ─────────────────────

export interface NoteBlock {
  kind: "heading" | "bullet" | "text";
  text: string;
}

function stripInline(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links -> their text
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/<!--.*?-->/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();
}

/** Deliberately small: headings, bullets and paragraphs are all release notes need. */
export function notesToBlocks(markdown: string, maxBlocks = 40): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  // Every release starts with a "Downloads" section of install instructions.
  // Someone looking at an update already knows how to install, so leave it out.
  let skippingDownloads = false;
  for (const rawLine of markdown.replace(/\r/g, "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const headingText = /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    if (headingText !== undefined) skippingDownloads = /^downloads?$/i.test(stripInline(headingText));
    if (skippingDownloads) continue;
    if (/^>\s?/.test(line)) continue; // quoted warnings (the SmartScreen note) aren't release notes
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^[-*+]\s+(.*)$/.exec(line);
    const text = stripInline(heading ? heading[1] : bullet ? bullet[1] : line);
    if (!text) continue;
    blocks.push({ kind: heading ? "heading" : bullet ? "bullet" : "text", text });
    if (blocks.length >= maxBlocks) break;
  }
  return blocks;
}
