# GoYTD

Wails v2 port of my old PySimpleGUI/pytube YouTube downloader. Just wanted to practice and learn some more GO

- **Backend:** everything lives in `main.go` (Wails bindings + [kkdai/youtube/v2](https://github.com/kkdai/youtube)).
- **Frontend:** React + TypeScript, UI built only with Radix (Themes, Toast, Icons) and Tailwind v4.

## Features
- Fetch video info and pick a stream (Video+Audio, video only, audio only)
- Native folder picker (remembered between launches)
- Concurrent downloads with live progress, speed, ETA and cancel
- Separate **Downloads** tab to monitor everything; errors shown as toasts
- **Library** tab with a built-in player for finished downloads and media already in the download folder (served to the webview at `/media/<id>` with Range support)
- Streams YouTube refuses (HTTP 403) are detected on fetch and shown as Blocked

## Develop / build
```bash
wails dev
wails build
```
The app bundle is written to `build/bin/goytd.app`.

Events emitted by the backend: `download:update` (a `DownloadInfo` snapshot, throttled to ~4/s per download) and `download:error`.
