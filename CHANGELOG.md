# Changelog

## Unreleased

- **Update notice:** Beacon checks GitHub Releases shortly after it starts and every few hours, and shows "Update available" in the status bar when there is a newer version. Click it (or the version number) for the release notes and a download button for your installer. It never installs anything by itself. You can skip a version, check by hand, or turn the automatic check off in the About dialog.
- **QR code for the tunnel link** (Ctrl+Shift+Q): scan it to open the tunnel on your phone. It is drawn inside the app, so it works offline.
- **Build id in the status bar:** builds from GitHub Actions show the commit they were made from, next to the version, so you can tell which build you're running.
- **Request inspector:** click any request in a live tunnel to see its headers and body (request and response), copy it as a cURL command, or replay it to your app. Sensitive header values (Authorization, cookies, API keys) are hidden until you choose to show them. Bodies are stored locally for 48 hours, only for text content and up to 64 KB.

## 1.1.0

The first release with the new desktop UI, installer progress, clean shutdown and Linux packaging. (Earlier tags v1.0.0 to v1.0.3 were the Windows-only builds.)

**Features**
- One-click Cloudflare Quick Tunnels for any local port, with live traffic, history and analytics
- A native-feeling desktop UI: frameless window with its own title bar, sidebar of active tunnels, status bar, keyboard shortcuts and toast messages
- Traffic chart, response and path breakdowns, and a filterable request log for every tunnel; final requests are kept when a tunnel stops
- Windows installer that sets up its runtime in the background with progress shown in the installer window
- Linux `.deb` package (experimental, untested on real hardware)

**Reliability**
- Updating over an existing install reuses Node.js, the server packages and `cloudflared` when they're still current, and stops anything left running from the previous version first
- Closing Beacon stops its background service and all tunnels, and the service shuts itself down if the app ever disappears
- If the background service can't start, Beacon shows the reason and a log file path instead of waiting forever
- `cloudflared` downloads in the background with visible progress and no longer blocks startup; interrupted downloads can't leave a broken file behind

**Security**
- The local API only accepts requests from Beacon's own window (CORS and Host checks), so a web page you visit can no longer create tunnels
- Port numbers are validated, and the app refuses to tunnel its own API port

**Fixes**
- Requests through a tunnel to an app listening only on IPv6 keep their POST bodies
- Each tunnel gets a free local proxy port instead of `port + 10000`, which collided and overflowed
- A tunnel whose `cloudflared` failed to start no longer stays "starting" forever
- Tunnels left "live" after a crash are marked as ended on the next start
- Raw-log retention is 48 hours as documented (a 30-minute test value was left in)
- Release builds no longer fail on a missing lockfile or the wrong Vite plugin import
