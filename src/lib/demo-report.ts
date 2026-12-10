import {
  buildStats,
  buildSummary,
  calculateScore,
  sortFindings,
} from "./scoring";
import { Finding, ScanReport } from "./types";

export function createVulnerableDemoReport(): ScanReport {
  const findings: Finding[] = sortFindings([
    {
      id: "demo-openai-leak",
      title: "Exposed OpenAI API Key",
      severity: "critical",
      category: "secret",
      source: "/_next/static/chunks/app/chat/page-9f41c8.js",
      line: 142,
      snippet: `const openai = new OpenAI({ apiKey: "sk-proj-••••••••8f2a", dangerouslyAllowBrowser: true });`,
      maskedSecret: "sk-proj-••••••••8f2a",
      impact:
        "Anyone can open Chrome DevTools, copy this OpenAI key in 5 seconds, and drain your entire API balance.",
      fixPrompt:
        'SECURITY FIX: Remove the exposed OpenAI API key (sk-proj-••••••••8f2a) and dangerouslyAllowBrowser: true from "/_next/static/chunks/app/chat/page-9f41c8.js". Move all OpenAI calls into a server-side Next.js API route (/api/chat) reading process.env.OPENAI_API_KEY, add IP rate limiting, and revoke the compromised key in platform.openai.com immediately.',
      pointsDeducted: 35,
    },
    {
      id: "demo-supabase-service",
      title: "Exposed Supabase service_role Master Key",
      severity: "critical",
      category: "secret",
      source: "/_next/static/chunks/main-app-3b20e.js",
      line: 88,
      snippet: `const sb = createClient("https://vibechat.supabase.co", "eyJhbGci••••••••9c1Q"); // NEXT_PUBLIC_SUPABASE_SERVICE_ROLE`,
      maskedSecret: "eyJhbGci••••••••9c1Q",
      impact:
        "CATASTROPHIC: A Supabase service_role JWT bypasses ALL Row-Level Security (RLS). Anyone with this token owns your entire database.",
      fixPrompt:
        'CRITICAL SECURITY FIX: Remove the Supabase service_role key (eyJhbGci••••••••9c1Q) from client bundle "/_next/static/chunks/main-app-3b20e.js". Client code must only use NEXT_PUBLIC_SUPABASE_ANON_KEY with strict RLS enabled. Rotate your Supabase JWT secret immediately.',
      pointsDeducted: 40,
    },
    {
      id: "demo-env-exposed",
      title: "Publicly Downloadable /.env File",
      severity: "critical",
      category: "exposure",
      source: "https://vibechat-ai.vercel.app/.env",
      snippet: `STRIPE_SECRET_KEY=sk_live_••••••••41a0\nDATABASE_URL=postgres://admin:••••••••@db.vibechat.io:5432/prod`,
      maskedSecret: "sk_live_••••••••41a0",
      impact:
        "Your raw environment file is publicly downloadable over HTTP, leaking production Stripe and Postgres credentials to anyone.",
      fixPrompt:
        'CRITICAL SECURITY FIX: Immediately remove ".env" from your public directory and Git repository, add ".env*" to .gitignore, configure secrets exclusively in Vercel Project Environment Variables, and rotate Stripe + Postgres credentials right now.',
      pointsDeducted: 35,
    },
    {
      id: "demo-sourcemap",
      title: "Public Production Source Maps Exposed (.js.map)",
      severity: "high",
      category: "exposure",
      source: "/_next/static/chunks/app/chat/page-9f41c8.js.map",
      snippet: `HTTP 200 OK · application/json · 418.4 KB · sourcesContent embedded`,
      impact:
        "Anyone can download your un-minified TypeScript source code, internal comments, and hidden API endpoints directly from DevTools.",
      fixPrompt:
        "SECURITY FIX: Disable production browser source maps by setting `productionBrowserSourceMaps: false` in next.config.ts (or `build: { sourcemap: false }` in vite.config.ts) and redeploy.",
      pointsDeducted: 16,
    },
    {
      id: "demo-unprotected-ai",
      title: "Unprotected AI API Route (No Rate Limit or Auth)",
      severity: "high",
      category: "code",
      source: "src/app/api/generate/route.ts",
      line: 14,
      snippet: `export async function POST(req: Request) { const { prompt } = await req.json(); return openai.chat.completions.create(...); }`,
      impact:
        "A single bot script can curl /api/generate 10,000 times in a row and leave you with a $600 surprise invoice overnight.",
      fixPrompt:
        'SECURITY FIX: Add IP rate limiting (e.g., Upstash Ratelimit or 20 req/min sliding window), input length caps, and user authentication to "src/app/api/generate/route.ts".',
      pointsDeducted: 18,
    },
    {
      id: "demo-missing-csp",
      title: "Missing 3 Core Security Headers",
      severity: "medium",
      category: "headers",
      source: "https://vibechat-ai.vercel.app (HTTP Response Headers)",
      snippet: `Missing: Content-Security-Policy, X-Frame-Options, Strict-Transport-Security`,
      impact:
        "Without CSP and X-Frame-Options, attackers can embed your app in invisible iframes (clickjacking) or run injected XSS scripts freely.",
      fixPrompt:
        "SECURITY FIX: Add security headers (Content-Security-Policy, X-Frame-Options: DENY, X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin-when-cross-origin, Strict-Transport-Security) inside next.config.ts headers() or vercel.json.",
      pointsDeducted: 12,
    },
    {
      id: "demo-localhost",
      title: "Hardcoded localhost:3001 Fallback in Production Bundle",
      severity: "low",
      category: "hygiene",
      source: "/_next/static/chunks/app/layout-119b.js",
      line: 27,
      snippet: `const API_BASE = process.env.NEXT_PUBLIC_API || "http://localhost:3001";`,
      impact:
        "Requests silently fail for real visitors whenever the production env variable is missing.",
      fixPrompt:
        'LAUNCH FIX: Remove the "http://localhost:3001" fallback in your frontend API helper and use relative "/api/..." routes.',
      pointsDeducted: 5,
    },
    {
      id: "demo-pass-https",
      title: "HTTPS / TLS Encryption Active",
      severity: "pass",
      category: "headers",
      source: "https://vibechat-ai.vercel.app",
      impact: "Traffic between visitors and the origin is encrypted over HTTPS.",
      fixPrompt: "No action needed — HTTPS is active.",
      pointsDeducted: 0,
    },
    {
      id: "demo-pass-git",
      title: "/.git/config Properly Blocked",
      severity: "pass",
      category: "exposure",
      source: "https://vibechat-ai.vercel.app/.git/config",
      impact: "Git repository metadata is not publicly downloadable.",
      fixPrompt: "No action needed — .git folder is blocked.",
      pointsDeducted: 0,
    },
  ]);

  const { score, grade } = calculateScore(findings);
  const stats = buildStats(findings, 9, 648_320, 34);

  return {
    id: `demo-${Date.now()}`,
    target: "https://vibechat-ai.vercel.app",
    mode: "demo",
    score,
    grade,
    scannedAt: new Date().toISOString(),
    durationMs: 1840,
    stats,
    findings,
    phases: [
      { id: "headers", label: "TLS & Security Headers", status: "warn", detail: "3 missing headers", durationMs: 210 },
      { id: "secrets", label: "JS Bundles & Secret Sweep", status: "crit", detail: "2 live keys leaked!", durationMs: 680 },
      { id: "exposure", label: "Exposed Files & Source Maps", status: "crit", detail: "/.env & .js.map open!", durationMs: 560 },
      { id: "hygiene", label: "Pre-Launch Hygiene", status: "warn", detail: "localhost fallback found", durationMs: 390 },
    ],
    telemetry: [
      { id: "t1", timestamp: "00:00.12", level: "info", message: "Target locked: https://vibechat-ai.vercel.app", meta: "INIT" },
      { id: "t2", timestamp: "00:00.34", level: "pass", message: "TLS 1.3 handshake verified", meta: "HTTPS" },
      { id: "t3", timestamp: "00:00.51", level: "warn", message: "Missing Content-Security-Policy & X-Frame-Options", meta: "HEADERS" },
      { id: "t4", timestamp: "00:00.78", level: "info", message: "Extracted 6 client JS bundles (648.3 KB total)", meta: "BUNDLES" },
      { id: "t5", timestamp: "00:01.05", level: "crit", message: "MATCH: OpenAI key sk-proj-••••••••8f2a in page-9f41c8.js", meta: "CRITICAL" },
      { id: "t6", timestamp: "00:01.28", level: "crit", message: "MATCH: Supabase service_role JWT in main-app-3b20e.js", meta: "CRITICAL" },
      { id: "t7", timestamp: "00:01.52", level: "crit", message: "EXPOSED: /.env returned raw credentials (HTTP 200)", meta: "CRITICAL" },
      { id: "t8", timestamp: "00:01.69", level: "warn", message: "EXPOSED: page-9f41c8.js.map publicly downloadable (418 KB)", meta: "HIGH" },
      { id: "t9", timestamp: "00:01.84", level: "crit", message: "Audit complete — Score 0/100 (Grade F) · 3 CRITICAL LEAKS", meta: "1840ms" },
    ],
    summary: buildSummary("vibechat-ai.vercel.app", score, stats),
  };
}
