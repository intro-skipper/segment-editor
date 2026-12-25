# Jellyfin Segment Editor

<div align="center">
  <p>
    <img alt="" src="images/icon.png" width="140" />
  </p>
  <p>
    Segment editing UI for Jellyfin (Intro/Recap/Outro/Preview/...).
  </p>
</div>

Manage Jellyfin Media Segment positions the simple way. This tool is in early stages of development.

- Create/Edit/Delete all kind of Segments (Intro, Outro, ...)
- Player to copy timestamps while you watch

It can run in two modes:

- Embedded in Jellyfin as a plugin page (recommended)
- Standalone web app that connects to a Jellyfin server you provide

## Install (Jellyfin plugin)

The web app is shipped to Jellyfin as the "Segment Editor" server plugin:

- Plugin repo: https://github.com/intro-skipper/segment-editor-plugin

Add the Intro Skipper plugin repository to Jellyfin, then install "Segment Editor" from the Catalog:

```
https://intro-skipper.org/manifest.json
```

> [!NOTE]
> This URL returns a manifest based on the Jellyfin version used to access it.
> It will not return a manifest when viewed in a browser (no Jellyfin version is provided).

## Requirements

- Jellyfin Server:
  - Plugin mode: 10.11.5 or later, and on Jellyfin 12, 12.4 or later
  - Standalone mode: 10.10 or later
- A segments provider that exposes segment read/write endpoints:
  - [Intro Skipper](https://github.com/intro-skipper/intro-skipper) (Jellyfin 10.10.2+)
  - [MediaSegments API](https://github.com/intro-skipper/jellyfin-plugin-ms-api) (Jellyfin 10.10.0 / 10.10.1)
- Standalone mode only: Jellyfin API key (recommended) or a username/password login

## Usage

### Plugin mode

- Open Jellyfin Web UI -> Dashboard -> "Segment Editor".
- Authentication is inherited from the Jellyfin web UI (no manual API key entry).
- Direct URL: `http://myserver:8096/SegmentEditor`. It signs in by itself only after the editor was opened from the Dashboard once in the same browser.

Plugin packaging repo: https://github.com/intro-skipper/segment-editor-plugin

### Standalone mode

- Start the app, open Settings, and enter your Jellyfin server URL.
- Authenticate using an API key (recommended) or username/password.

API keys can be created in Jellyfin: Dashboard -> API Keys.

> [!IMPORTANT]
> In standalone mode, credentials are stored in the browser via `localStorage` (`segment-editor-api`).
> Treat API keys as secrets.

### Playback tips

When a file with multiple audio tracks is direct-played, switching the audio track normally requires
restarting the stream as a transcode, because most browsers do not expose the HTML `audioTracks` API.

- **Safari** supports native in-place audio switching out of the box.
- **Chromium browsers (Chrome, Edge, ...)** ship the API behind a flag. Enabling
  "Experimental Web Platform features" in `chrome://flags` (or launching with
  `--enable-blink-features=AudioVideoTracks`) lets the player switch audio in place without
  interrupting playback. Note that the chrome://flags route enables a broader set of experimental
  features browser-wide; if the native switch fails for a particular file, the player automatically
  falls back to the transcode restart.
- **Firefox** has no working version of the API; audio switching always uses the transcode restart.
  MKV files are direct-played from Firefox 160 on.

## Development

Prereqs: Node.js (LTS) and `pnpm`.

```bash
pnpm install
pnpm dev
```

- Dev server: http://localhost:3000
- Tests: `pnpm test`
- Lint: `pnpm lint`
- Format/fix: `pnpm format`
- Format check: `pnpm check`
- Mock dev server: `pnpm dev:mock` starts Vite with a mock Jellyfin server and auto-login when no non-mock login is cached. Set `VITE_MOCK_SERVER_AUTO_LOGIN=force` to overwrite cached credentials. Use `FFMPEG_PATH=/path/to/ffmpeg` when ffmpeg is not on `PATH`.

## Build

### Standalone build

```bash
pnpm build
```

- Output: `dist/`

### Jellyfin plugin build

```bash
pnpm build:plugin
```

- Output: `dist-plugin/`
- Uses relative asset URLs so it works under a Jellyfin base URL. Every file in `assets/` has a hash in its name, so an update is never mixed with cached files.

## Hosting notes

The player/subtitle stack benefits from `SharedArrayBuffer`.
If you host the standalone build yourself, you may need cross-origin isolation headers:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: credentialless`

(`vite dev` and `vite preview` set these headers automatically; see `vite.config.ts`.)
