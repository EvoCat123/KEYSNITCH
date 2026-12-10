# KEYSNITCH Backend API & Engine Reference

Everything your frontend needs to wire up **KEYSNITCH** in minutes.

## REST API Endpoints

### 1. `GET /api/health`
Returns service status and available endpoints.

### 2. `GET /api/scan/demo`
Returns a realistic vulnerable vibe-coded app `ScanReport` (`https://vibechat-ai.vercel.app`) for 1-click live demos.

### 3. `POST /api/scan/url`
Scans a live public website URL (HTML, HTTP security headers, up to 12 same-origin JS bundles, 18+ secret signatures + Supabase `service_role` JWT decoder, public `.js.map` source maps, safe read-only `/.env` & `/.git/config` probes, and launch metadata).
- **Body:** `{ "url": "https://example.com" }`
- **Response (`200`):** `ScanReport`
- **Error (`400` / `422` / `429`):** `{ "error": "Human-readable reason" }`

### 4. `POST /api/scan/github`
Scans a public GitHub repository (committed `.env`/`.pem`/`.key` files, up to 35 prioritized source/API/config files, hardcoded secrets, AI-coded vulnerabilities like unprotected AI API routes, SQL interpolation, XSS sinks, `NEXT_PUBLIC_` secrets, `productionBrowserSourceMaps`).
- **Body:** `{ "repo": "owner/repo" }` or `{ "repo": "https://github.com/owner/repo" }`
- **Response (`200`):** `ScanReport`

### 5. `POST /api/scan/vs`
Head-to-head **VS Mode**: scans two targets (any mix of live URLs or GitHub repos) in parallel and returns a `VsBattleReport` with `winner` (`"A" | "B" | "tie"`), `scoreDelta`, `verdict`, `reportA`, and `reportB`.
- **Body:** `{ "targetA": "https://site-a.com", "targetB": "https://site-b.com" }`
- **Response (`200`):** `VsBattleReport`

---

## Client-Side Helpers (`src/lib/`)

Import these straight into your frontend components:
- `scanBrowserFileList(fileList)` from `@/lib/folder-scanner` — **100% private in-browser local folder scanner** (connects directly to `<input type="file" webkitdirectory />` or drag-and-drop; returns the exact same `ScanReport` type without uploading user code).
- `calculateScore(findings, simulatedFixedIds)` from `@/lib/scoring` — live **Simulate Fix** score & grade recalculator.
- `buildMasterFixPrompt(report, simulatedFixedIds)` from `@/lib/scoring` — builds a single copy-paste Master Fix Prompt for Cursor/Claude/Antigravity.
- `formatBytes(bytes)` from `@/lib/scoring` — formats scanned byte counts cleanly.
