#!/usr/bin/env node
// Dispatcher for `npm run build:installer` (see package.json).
//
// Node itself runs the same on every OS, so it's the right tool for this
// one job: detect the platform, then hand off to the real platform-specific
// script. This file is never shipped -- it isn't under vite-src/, isn't
// referenced by resourcesPath or cli.copyItems, so it can't end up inside
// a packaged build even by accident.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const installerDir = dirname(fileURLToPath(import.meta.url));

const PLATFORM_COMMANDS = {
  win32: () => [
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(installerDir, "windows", "build-installer.ps1")],
  ],
  linux: () => ["bash", [join(installerDir, "linux", "build-installer.sh")]],
  // darwin: not implemented yet
};

const build = PLATFORM_COMMANDS[process.platform];
if (!build) {
  console.error(`No installer build path for platform "${process.platform}" yet.`);
  process.exit(1);
}

const [cmd, args] = build();
if (!existsSync(args[args.length - 1])) {
  console.error(`Expected installer script not found: ${args[args.length - 1]}`);
  process.exit(1);
}

const result = spawnSync(cmd, args, { stdio: "inherit" });
process.exit(result.status ?? 1);
