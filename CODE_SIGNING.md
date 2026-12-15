# Code signing policy

Free code signing for Beacon's Windows installer is provided by
[SignPath.io](https://about.signpath.io/), with the certificate issued by the
[SignPath Foundation](https://signpath.org/).

## What is signed

Only the Windows installer (`Beacon-Setup-<version>.exe`), and only when it was
built from this repository's source by the
[release workflow](.github/workflows/release.yml) on GitHub-hosted runners. The
Linux packages are not signed this way.

## Team roles

Beacon is a one-person project, so every role is held by the maintainer.

| Role | Who |
| --- | --- |
| Author (writes the code) | [Sutauruki](https://github.com/sutauruki) |
| Reviewer | [Sutauruki](https://github.com/sutauruki) |
| Approver (approves each release signing request) | [Sutauruki](https://github.com/sutauruki) |

Every release signing request is approved by hand in SignPath before the
signed installer is published.

## Privacy policy

Beacon does not collect analytics or telemetry, and it does not send any
information to its author. Tunnel history and request logs are kept in a local
database on your own computer. That includes the headers and, for text content,
the bodies (up to 64 KB each) of requests that pass through a tunnel, which Beacon
shows in its request inspector and uses for replay. Raw request records, with
their details, are deleted automatically after 48 hours.

Beacon only makes network connections that are part of what it does:

- **When it is installed or updated:** the setup script downloads a portable
  Node.js from nodejs.org and the server's npm packages from registry.npmjs.org.
- **The first time it runs:** it downloads `cloudflared` from
  [Cloudflare's GitHub releases](https://github.com/cloudflare/cloudflared/releases).
  It is kept for later versions and only downloaded again if it is missing.
- **While it is running:** it asks GitHub (`api.github.com`) for the latest
  release shortly after it starts and every few hours, to tell you when an update
  is available. Nothing but the usual request details (such as your IP address)
  is sent, and Beacon never downloads or installs an update by itself. You can turn
  this off in the About dialog (click the version number in the status bar).
- **When you start a tunnel:** `cloudflared` connects to Cloudflare to create a
  public `trycloudflare.com` address for the local port you chose. Anyone with
  that address can reach that port, through Cloudflare, until you stop the
  tunnel.

Beacon does not transfer any other information to other networked systems
unless you specifically ask it to.
