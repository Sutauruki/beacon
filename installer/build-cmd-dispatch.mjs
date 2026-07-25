#!/usr/bin/env node
// Dispatcher for neutralino.config.json's frontendLibrary.buildCommand.
// `neu build` runs this on EVERY platform, so it can't be hardcoded to
// PowerShell the way it used to be -- that made `neu build` fail
// immediately on Linux (tried to shell out to a nonexistent `powershell`).
//
// Never shipped: not under vite-src/, not part of resourcesPath or
// cli.copyItems.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const installerDir = dirname(fileURLToPath(import.meta.url));

const PLATFORM_COMMANDS = {
  win32: () => [
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(installerDir, "windows", "build-cmd-wrapper.ps1")],
  ],
  linux: () => ["bash", [join(installerDir, "linux", "build-cmd-wrapper.sh")]],
  // darwin: not implemented yet
};

const build = PLATFORM_COMMANDS[process.platform];
if (!build) {
  console.error(`No buildCommand wrapper for platform "${process.platform}" yet.`);
  process.exit(1);
}

const [cmd, args] = build();
if (!existsSync(args[args.length - 1])) {
  console.error(`Expected build-cmd-wrapper not found: ${args[args.length - 1]}`);
  process.exit(1);
}

const result = spawnSync(cmd, args, { stdio: "inherit" });
process.exit(result.status ?? 1);
