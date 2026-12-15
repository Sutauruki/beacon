<div align="center">

# Beacon

**A local-first GUI for tunneling localhost to the internet — free, open source, no account required.**

[![Sponsor](https://img.shields.io/badge/sponsor-%E2%9D%A4-red)](https://github.com/sponsors/Sutauruki)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform: Windows | Linux](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-0078D6)](#installation)

</div>

---

Beacon wraps [cloudflared](https://github.com/cloudflare/cloudflared) Quick Tunnels in a real desktop dashboard: spin up a public URL for anything running on your machine, watch live traffic as it happens, and see exactly what's hitting your server — without paying for a service that does the same thing.

<!-- ![Beacon screenshot](./docs/screenshot.png) -->
*(screenshot coming soon)*

## Why

Tools like ngrok are great, but the useful parts — a dashboard, request history, traffic analytics — are usually gated behind a paid plan or an account you have to manage. Cloudflare's `cloudflared` already gives you free, no-signup tunnels; it just doesn't give you anywhere to *see* them. Beacon is the missing dashboard: entirely local, no telemetry, no account, no subscription.

## Features

- **One-click tunnels** — spin up a Cloudflare Quick Tunnel for any local port, no Cloudflare account needed
- **Live traffic view** — see requests hit your tunnel in real time over a WebSocket feed, with automatic polling fallback if the socket drops
- **Full WebSocket support** — the reverse proxy handles `Upgrade` requests properly, so tunneling a dev server with HMR (Next.js, Vite, etc.) just works
- **History and analytics** — every tunnel's traffic is logged, rolled up over time, and kept queryable long after the tunnel itself is closed
- **Snapshot on stop** — closing a tunnel freezes its last 500 requests for reference instead of losing them
- **A real desktop app** — a frameless native-feeling window with its own title bar, sidebar and keyboard shortcuts (Ctrl+N new tunnel, Ctrl+1–9 switch tunnel), packaged with [Neutralino.js](https://neutralino.js.org/)
- **Request inspector** — click a request to see its headers and body, copy it as cURL, or replay it to your app (great for webhooks)
- **Update notice** — Beacon tells you when a new release is out and links straight to the installer (switch it off in the About dialog)
- **Clean shutdown** — closing Beacon stops its background service and every tunnel; nothing keeps running invisibly
- **Update-friendly** — updating reuses the Node.js runtime, server packages and `cloudflared` you already have instead of downloading them again
- **No system Node.js required** — ships its own portable runtime

## Installation

**[Download the latest release](https://github.com/Sutauruki/beacon/releases)**

- **Windows — `Beacon-Setup-*.exe`** (small installer). It sets up Beacon's own Node.js runtime and server packages while installing (internet needed once; progress is shown in the installer), and `cloudflared` is downloaded the first time Beacon runs and kept across updates. Updating over an existing install is supported.
- **Windows portable — `beacon-slim.zip`**: unzip anywhere, run `bootstrap.ps1` once, then launch `beacon-win_x64.exe`.
- **Linux (experimental) — `Beacon-Setup-*.deb`**: `sudo apt install ./Beacon-Setup-*.deb`. It is built automatically but has not been tested on real hardware yet, so please report problems.

> **Windows SmartScreen:** until the installer is code-signed you may see "Windows protected your PC". Choose **More info**, then **Run anyway**. Free code signing through the [SignPath Foundation](#code-signing-policy) is being set up.

macOS isn't supported yet — see [Roadmap](#roadmap).

## Building from source

**Prerequisites:** Node.js ≥ 20, [Neutralino CLI](https://neutralino.js.org/) (`npm install -g @neutralinojs/neu`), PowerShell 5.1+ (built into Windows). Inno Setup 6+ if you want to build the installer specifically.

```powershell
git clone https://github.com/Sutauruki/beacon.git
cd beacon
npm install
```
`npm install` at the repo root also installs `server/` and `vite-src/`'s dependencies automatically (via the root `postinstall` script) -- no need to `cd` into each separately.

**Development** (hot reload, runs backend + frontend together):
```powershell
cd vite-src
npm run dev2
```

**Full portable build** (bundles everything, no internet needed after building — see [PACKAGING.md](./PACKAGING.md) for the full breakdown):
```powershell
.\installer\windows\build-portable.ps1 -Clean
neu build
```

**Slim installer build**:
```powershell
npm run build:installer
```

See [PACKAGING.md](./PACKAGING.md) for the full architecture behind both build paths, why they're structured the way they are, and known limitations.

## Tech stack

| Layer | Tech |
|---|---|
| Backend | [Fastify](https://fastify.dev/), TypeScript |
| Database | SQLite via [Drizzle ORM](https://orm.drizzle.team/) |
| Frontend | React, Vite, Tailwind CSS, [Lucide](https://lucide.dev/) icons |
| Desktop shell | [Neutralino.js](https://neutralino.js.org/) |
| Tunneling | [cloudflared](https://github.com/cloudflare/cloudflared) Quick Tunnels |

## Project structure

```
beacon/
├── server/              Fastify backend (TypeScript)
│   ├── src/
│   │   ├── cloudflared/ Downloads and manages the cloudflared binary
│   │   ├── db/          Drizzle schema, client, migrations
│   │   ├── proxy/       Reverse proxy (HTTP + WebSocket)
│   │   ├── tunnels/     Tunnel lifecycle management
│   │   ├── ws/          Live traffic broadcast to the frontend
│   │   └── jobs/        Traffic log rollup job
│   └── drizzle/         SQL migrations
├── vite-src/             React frontend + Neutralino entry point
│   └── src/
├── installer/
│   ├── windows/          Windows build scripts: build-portable.ps1 (full
│   │                     portable build), setup-node-runtime.ps1, the
│   │                     slim/Inno Setup installer scripts and bootstrap.ps1
│   └── linux/            .deb packaging and bootstrap.sh
└── neutralino.config.json
```

## Roadmap

- [x] Request details and replay: headers and bodies, copy as cURL, re-send a request (handy for webhooks)
- [x] QR code for a tunnel's link, for opening it on a phone
- [x] Update notice from GitHub Releases (one-click installing is not planned yet)
- [ ] System tray, run in the background, start with Windows
- [ ] Light theme and export of the request log
- [ ] Custom domains for tunnels (beyond Cloudflare's random `trycloudflare.com` URLs)
- [ ] macOS support

## Contributing

Issues and PRs welcome. This is a young project — if something's broken or missing, opening an issue is genuinely useful, not a bother.

## Support

Beacon is free and will stay free. If it's useful to you, [sponsoring on GitHub](https://github.com/sponsors/Sutauruki) helps justify the time that goes into it — no pressure either way.

## Code signing policy

Free code signing for the Windows installer is provided by [SignPath.io](https://about.signpath.io/), certificate by the [SignPath Foundation](https://signpath.org/). See the [code signing policy](./CODE_SIGNING.md) for what is signed, who approves releases, and Beacon's privacy policy.

## License

[MIT](./LICENSE)