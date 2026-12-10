# KEYSNITCH

**Don't ship leaked keys.** A live security & leak scanner built specifically for vibe-coded web apps.

Paste any **Live URL**, **Public GitHub Repo**, or drop a **Local Project Folder** (100% private in-browser) to catch exposed API keys, open `.env` files, public `.js.map` source maps, missing security headers, and AI-coded backend traps—with **1-click Fix Prompts** ready to paste straight into Cursor, Claude, or Antigravity.

## Features
- **Live URL Audit (`/api/scan/url`)** — Audits HTTP security headers, extracts same-origin client JS bundles, sweeps 18+ secret signatures + Supabase `service_role` JWT decoding, checks public source maps (`.js.map`), probes exposed `/.env` & `/.git/config` safely with soft-404 filtering, and flags launch metadata issues.
- **Public GitHub Repo Audit (`/api/scan/github`)** — Flags committed `.env`/`.pem`/`.key` files and scans prioritized source/API/config files for hardcoded keys, unprotected AI routes (no rate-limit/auth), `NEXT_PUBLIC_` secret prefixes, SQL interpolation, XSS sinks, and `eval()`.
- **100% Private Local Folder Scan** — Runs entirely inside the browser via `scanBrowserFileList` so private code never leaves your machine.
- **1v1 VS Showdown Mode (`/api/scan/vs`)** — Runs two live URLs or repos head-to-head and crowns the cleaner build.
- **Interactive Fix Simulator & Audit Cards** — Toggle simulated fixes to watch your Security Score (`0–100`) & Grade (`F → A+`) climb live, copy surgical AI fix prompts in 1 click, or export a `1200×630` PNG Audit Card.

## Run Locally
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.
