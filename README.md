# KEYSNITCH

**Live App:** https://evocat123.github.io/KEYSNITCH/

**Don't ship leaked keys.** A live security & API key leak scanner built specifically for vibe-coded web apps—running 100% in the browser on GitHub Pages.

## Features
- **Live URL Audit** — Extracts public client JS bundles, sweeps 18+ secret signatures + Supabase `service_role` JWT decoding, checks public source maps (`.js.map`), probes exposed `/.env` & `/.git/config` safely with soft-404 filtering, and audits launch hygiene.
- **Public GitHub Repo Audit** — Flags committed `.env`/`.pem`/`.key` files and scans prioritized source/API/config files for hardcoded keys, unprotected AI routes (no rate-limit/auth), `NEXT_PUBLIC_` secret prefixes, SQL interpolation, XSS sinks, and `eval()`.
- **100% Private Local Folder Scan** — Runs entirely inside your browser; private code never leaves your machine.
- **1v1 VS Showdown Mode** — Runs any two live URLs or GitHub repos head-to-head and crowns the cleaner build.
- **Interactive Fix Simulator & PNG Audit Cards** — Toggle simulated fixes to watch your Security Score (`0–100`) & Grade (`F → A+`) climb live, copy 1-click Cursor/Claude fix prompts, or download a `1200×630` PNG Audit Card.

## Run Locally
```bash
npm install
npm run dev
```
