#!/usr/bin/env node
// Runs automatically before `npm run build` and `npm run dev` (npm's
// pre<script> convention -- see package.json's "prebuild"/"predev").
//
// installer.ts itself is NOT checked into git (see .gitignore) -- it's
// generated here, per build, by copying the real platform-specific file
// over it. This means a Windows build's compiled output never contains a
// single string from installer.linux.ts (a Linux download URL, a Linux
// path) and vice versa: there's no runtime `if (platform === ...)`
// branching for tsc to leave both halves sitting in dist/.
//
// manager.ts always does `import { ... } from "./cloudflared/installer"`
// and never needs to know which file that resolved to.

const fs = require("fs");
const path = require("path");

const PLATFORM_FILE = {
  win32: "installer.win.ts",
  linux: "installer.linux.ts",
  // darwin: "installer.mac.ts",  // not implemented yet
};

const cloudflaredDir = path.join(__dirname, "..", "src", "cloudflared");
const sourceName = PLATFORM_FILE[process.platform];

if (!sourceName) {
  console.error(
    `No cloudflared installer available for platform "${process.platform}" yet.`,
  );
  process.exit(1);
}

const sourcePath = path.join(cloudflaredDir, sourceName);
const destPath = path.join(cloudflaredDir, "installer.ts");

if (!fs.existsSync(sourcePath)) {
  console.error(`Expected ${sourcePath} to exist but it's missing.`);
  process.exit(1);
}

fs.copyFileSync(sourcePath, destPath);
console.log(`cloudflared installer: ${sourceName} -> installer.ts (${process.platform})`);
