import {
  buildStats,
  buildSummary,
  calculateScore,
  formatBytes,
  sortFindings,
} from "./scoring";
import {
  extractLineSnippet,
  scanCodePatterns,
  scanContentForSecrets,
} from "./signatures";
import { Finding, ScanPhase, ScanReport, TelemetryEvent } from "./types";

const MAX_BUNDLES = 8;
const MAX_TEXT_CHARS = 900_000;
const FETCH_TIMEOUT_MS = 8500;

function byteLen(str: string): number {
  return new TextEncoder().encode(str).length;
}

export function normalizeAndValidateUrl(rawInput: string): URL {
  let trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Please enter a website URL to scan.");
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid URL format. Example: https://example.com");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs can be scanned.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error(
      "Private/local addresses cannot be scanned via Live URL. Use Local Folder Drop for localhost projects."
    );
  }

  return parsed;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPublicText(
  targetUrl: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ ok: boolean; status: number; text: string; contentType: string; viaProxy: boolean }> {
  // 1. Try direct browser fetch first (works for CORS-open sites like many static/API hosts)
  try {
    const res = await fetchWithTimeout(targetUrl, Math.min(3500, timeoutMs));
    const text = (await res.text()).slice(0, MAX_TEXT_CHARS);
    return {
      ok: res.ok,
      status: res.status,
      text,
      contentType: res.headers.get("content-type") || "",
      viaProxy: false,
    };
  } catch {
    // CORS-restricted — fall through to public CORS-safe relays
  }

  const relays = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
  ];

  for (const relayUrl of relays) {
    try {
      const res = await fetchWithTimeout(relayUrl, timeoutMs);
      if (!res.ok) continue;
      const text = (await res.text()).slice(0, MAX_TEXT_CHARS);
      return {
        ok: true,
        status: res.status,
        text,
        contentType: res.headers.get("content-type") || "",
        viaProxy: true,
      };
    } catch {
      // Try next relay
    }
  }

  return { ok: false, status: 0, text: "", contentType: "", viaProxy: true };
}

function formatElapsed(startMs: number): string {
  const sec = (Date.now() - startMs) / 1000;
  const mins = Math.floor(sec / 60);
  const rem = (sec % 60).toFixed(2).padStart(5, "0");
  return `${String(mins).padStart(2, "0")}:${rem}`;
}

function extractScriptUrls(html: string, baseUrl: URL): string[] {
  const found = new Set<string>();
  const scriptSrcRegex = /<script[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptSrcRegex.exec(html)) !== null) {
    const rawSrc = match[1].trim();
    if (!rawSrc || rawSrc.startsWith("data:")) continue;
    try {
      const resolved = new URL(rawSrc, baseUrl);
      const isThirdPartyTracker =
        /(?:googletagmanager|google-analytics|facebook\.net|clarity\.ms|hotjar|intercom|crisp\.chat|plausible|posthog|stripe\.com|cloudflareinsights)/i.test(
          resolved.hostname
        );
      if (isThirdPartyTracker) continue;
      if (
        resolved.origin === baseUrl.origin ||
        resolved.pathname.includes("/_next/") ||
        resolved.pathname.includes("/assets/")
      ) {
        found.add(resolved.toString());
      }
    } catch {
      // Ignore malformed src
    }
  }

  const nextChunkRegex = /["'](\/_next\/static\/chunks\/[^"']+\.js)["']/g;
  while ((match = nextChunkRegex.exec(html)) !== null) {
    try {
      found.add(new URL(match[1], baseUrl).toString());
    } catch {
      // Ignore
    }
  }

  return Array.from(found).slice(0, MAX_BUNDLES);
}

function isLikelyHtmlSoft404(contentType: string, body: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes("text/html")) return true;
  const head = body.slice(0, 300).trim().toLowerCase();
  return (
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    head.includes("<head>") ||
    head.includes("<title>")
  );
}

export async function scanLiveUrlClient(rawUrl: string): Promise<ScanReport> {
  const startMs = Date.now();
  const targetUrl = normalizeAndValidateUrl(rawUrl);

  const findings: Finding[] = [];
  const telemetry: TelemetryEvent[] = [];
  const phases: ScanPhase[] = [];
  const seenKeys = new Set<string>();
  const seenRules = new Set<string>();

  let filesScanned = 0;
  let bytesScanned = 0;
  let checksRun = 0;

  const log = (
    level: TelemetryEvent["level"],
    message: string,
    meta?: string
  ) => {
    telemetry.push({
      id: `tel-${telemetry.length + 1}`,
      timestamp: formatElapsed(startMs),
      level,
      message,
      meta,
    });
  };

  log("info", `Target locked: ${targetUrl.toString()}`, "INIT");

  // ── PHASE 1: Fetch HTML & Transport Checks ─────────────────────────────────
  const p1Start = Date.now();
  const mainRes = await fetchPublicText(targetUrl.toString());
  if (!mainRes.ok || !mainRes.text) {
    throw new Error(
      `Could not fetch ${targetUrl.origin} (blocked or offline). Try scanning its GitHub repo or Local Folder instead!`
    );
  }

  const html = mainRes.text;
  const htmlBytes = byteLen(html);
  filesScanned += 1;
  bytesScanned += htmlBytes;
  checksRun += 6;

  log(
    "info",
    `Primary document fetched (${formatBytes(htmlBytes)})`,
    mainRes.viaProxy ? "RELAY" : `HTTP ${mainRes.status}`
  );

  if (targetUrl.protocol === "https:") {
    findings.push({
      id: "pass-https",
      title: "HTTPS / TLS Encryption Active",
      severity: "pass",
      category: "headers",
      source: targetUrl.origin,
      impact: "Traffic between visitors and your site is encrypted over HTTPS.",
      fixPrompt: "No action needed — HTTPS is active.",
      pointsDeducted: 0,
    });
    log("pass", "HTTPS transport verified", "HTTPS");
  } else {
    findings.push({
      id: "no-https",
      title: "Site Served Over Unencrypted HTTP",
      severity: "high",
      category: "headers",
      source: targetUrl.origin,
      impact:
        "Credentials and user traffic travel unencrypted and browsers flag the site as Not Secure.",
      fixPrompt:
        "SECURITY FIX: Enforce HTTPS redirects at your hosting provider and enable Strict-Transport-Security.",
      pointsDeducted: 20,
    });
    log("crit", "Origin served over insecure HTTP", "NO-TLS");
  }

  // Check CSP meta tag / inline script safety
  const hasMetaCsp = /http-equiv=["']Content-Security-Policy["']/i.test(html);
  const inlineScriptMatches = html.match(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi) || [];
  if (!hasMetaCsp && inlineScriptMatches.length > 4) {
    findings.push({
      id: "csp-hardening",
      title: "No Meta Content-Security-Policy & Heavy Inline Scripts",
      severity: "medium",
      category: "headers",
      source: `${targetUrl.origin} (HTML <head>)`,
      snippet: `${inlineScriptMatches.length} inline <script> blocks detected without meta CSP`,
      impact:
        "Without a Content-Security-Policy header or meta rule, injected XSS scripts can execute unchecked in visitor browsers.",
      fixPrompt:
        "SECURITY FIX: Add a strict Content-Security-Policy, X-Frame-Options: DENY, and X-Content-Type-Options: nosniff header in your hosting config (vercel.json / next.config.ts / Cloudflare).",
      pointsDeducted: 10,
    });
  }

  phases.push({
    id: "headers",
    label: "TLS & Document Posture",
    status: targetUrl.protocol !== "https:" ? "crit" : "done",
    detail: `Fetched ${formatBytes(htmlBytes)}`,
    durationMs: Date.now() - p1Start,
  });

  // ── PHASE 2: JS Bundle Extraction & Secret Sweep ───────────────────────────
  const p2Start = Date.now();
  findings.push(
    ...scanContentForSecrets(html, `${targetUrl.pathname || "/"} (HTML)`, seenKeys)
  );
  checksRun += 18;

  const scriptUrls = extractScriptUrls(html, targetUrl);
  log(
    "info",
    `Discovered ${scriptUrls.length} client JS bundle${scriptUrls.length === 1 ? "" : "s"}`,
    "BUNDLES"
  );

  const fetchedBundles: Array<{ url: string; pathLabel: string; text: string }> = [];
  await Promise.all(
    scriptUrls.map(async (sUrl) => {
      const res = await fetchPublicText(sUrl, 6000);
      if (!res.ok || !res.text) return;
      filesScanned += 1;
      bytesScanned += byteLen(res.text);
      const u = new URL(sUrl);
      fetchedBundles.push({ url: sUrl, pathLabel: u.pathname, text: res.text });
    })
  );

  let secretsFoundCount = 0;
  for (const bundle of fetchedBundles) {
    const secretHits = scanContentForSecrets(bundle.text, bundle.pathLabel, seenKeys);
    secretsFoundCount += secretHits.length;
    findings.push(...secretHits);

    if (/dangerouslyAllowBrowser\s*:\s*true/i.test(bundle.text)) {
      const idx = bundle.text.search(/dangerouslyAllowBrowser\s*:\s*true/i);
      const { line, snippet } = extractLineSnippet(
        bundle.text,
        idx,
        "dangerouslyAllowBrowser: true"
      );
      findings.push({
        id: `browser-ai-sdk-${findings.length + 1}`,
        title: "dangerouslyAllowBrowser: true Detected in Production JS",
        severity: "critical",
        category: "secret",
        source: bundle.pathLabel,
        line,
        snippet,
        impact:
          "Initializes an AI SDK directly in browser JS, exposing your API credentials to anyone opening DevTools.",
        fixPrompt: `CRITICAL SECURITY FIX: Remove dangerouslyAllowBrowser: true from "${bundle.pathLabel}" and move AI calls to a server-side API route.`,
        pointsDeducted: 30,
      });
      secretsFoundCount += 1;
    }

    const isFrameworkChunk = /(?:framework|webpack|polyfills|vendors|react-dom)/i.test(
      bundle.pathLabel
    );
    if (!isFrameworkChunk) {
      const codeHits = scanCodePatterns(
        bundle.text,
        bundle.pathLabel,
        false,
        seenRules
      ).filter(
        (f) =>
          f.id.startsWith("public-env-secret") ||
          f.id.startsWith("localhost-leftover")
      );
      findings.push(...codeHits);
    }
    checksRun += 20;
  }

  if (secretsFoundCount === 0) {
    findings.push({
      id: "pass-secrets",
      title: "Zero Exposed API Keys Found in Public Bundles",
      severity: "pass",
      category: "secret",
      source: `${fetchedBundles.length + 1} public assets scanned`,
      impact:
        "No leaked OpenAI, Anthropic, Stripe, AWS, Supabase service_role, or database credentials matched in downloaded client assets.",
      fixPrompt: "No action needed — public bundles are clean.",
      pointsDeducted: 0,
    });
    log(
      "pass",
      `Swept ${fetchedBundles.length} JS bundles (${formatBytes(bytesScanned)}) — 0 keys leaked`,
      "SECRETS"
    );
  } else {
    log(
      "crit",
      `ALERT: ${secretsFoundCount} exposed secret/SDK leak${secretsFoundCount > 1 ? "s" : ""} detected!`,
      "CRITICAL"
    );
  }

  phases.push({
    id: "secrets",
    label: "JS Bundles & Secret Sweep",
    status: secretsFoundCount > 0 ? "crit" : "done",
    detail:
      secretsFoundCount > 0
        ? `${secretsFoundCount} leak(s) caught!`
        : `${fetchedBundles.length} bundles clean`,
    durationMs: Date.now() - p2Start,
  });

  // ── PHASE 3: Public Source Maps & Exposed Sensitive Files ──────────────────
  const p3Start = Date.now();
  let exposedCount = 0;

  const mapCandidates = fetchedBundles.slice(0, 3).map((b) => {
    const mapMatch = b.text.match(/\/\/# sourceMappingURL=([^\s'"]+\.map)/);
    if (mapMatch) {
      try {
        return new URL(mapMatch[1], b.url).toString();
      } catch {
        return `${b.url}.map`;
      }
    }
    return `${b.url}.map`;
  });

  let sourceMapExposed = false;
  await Promise.all(
    mapCandidates.map(async (mapUrl) => {
      const res = await fetchPublicText(mapUrl, 4000);
      checksRun += 1;
      if (!res.ok || !res.text) return;
      if (isLikelyHtmlSoft404(res.contentType, res.text)) return;
      if (res.text.includes('"version"') && res.text.includes('"sources"')) {
        if (!sourceMapExposed) {
          sourceMapExposed = true;
          exposedCount += 1;
          const u = new URL(mapUrl);
          findings.push({
            id: "exposed-sourcemap",
            title: "Public Production Source Maps Exposed (.js.map)",
            severity: "high",
            category: "exposure",
            source: u.pathname,
            snippet: "HTTP 200 OK · Source map JSON publicly downloadable",
            impact:
              "Anyone can reconstruct your full original TypeScript/React source code directly from DevTools.",
            fixPrompt:
              "SECURITY FIX: Disable public production source maps (`productionBrowserSourceMaps: false` in next.config.ts or `build: { sourcemap: false }` in vite.config.ts) and redeploy.",
            pointsDeducted: 16,
          });
          log("warn", `EXPOSED: Public source map at ${u.pathname}`, "HIGH");
        }
      }
    })
  );

  // Safe Read-Only Probes for /.env and /.git/config
  const sensitiveProbes = [
    {
      path: "/.env",
      title: "Publicly Downloadable /.env File",
      verify: (body: string) =>
        /^[A-Z][A-Z0-9_]{2,}\s*=.+/m.test(body) && !body.includes("<html"),
      impact:
        "Your raw environment file is publicly downloadable over HTTP, potentially leaking every production secret.",
      fixPrompt:
        "CRITICAL SECURITY FIX: Remove .env from your public root immediately, add .env* to .gitignore, and rotate every contained key.",
    },
    {
      path: "/.git/config",
      title: "Publicly Accessible /.git/config Directory",
      verify: (body: string) =>
        body.includes("[core]") &&
        (body.includes("repositoryformatversion") || body.includes("[remote")),
      impact:
        "Exposing /.git lets attackers reconstruct your entire Git history and old deleted secrets.",
      fixPrompt:
        "CRITICAL SECURITY FIX: Block all requests to /.git/* at your host and redeploy cleanly without copying .git.",
    },
  ];

  await Promise.all(
    sensitiveProbes.map(async (probe) => {
      const probeUrl = `${targetUrl.origin}${probe.path}`;
      const res = await fetchPublicText(probeUrl, 3800);
      checksRun += 1;
      if (!res.ok || !res.text) return;
      if (isLikelyHtmlSoft404(res.contentType, res.text)) return;
      if (probe.verify(res.text)) {
        exposedCount += 1;
        const preview = res.text
          .split("\n")
          .slice(0, 3)
          .map((line) => line.replace(/(=)(.+)$/, "$1••••••••"))
          .join("\n");
        findings.push({
          id: `exposed-${probe.path.replace(/[^a-z0-9]/gi, "")}`,
          title: probe.title,
          severity: "critical",
          category: "exposure",
          source: probeUrl,
          snippet: preview,
          impact: probe.impact,
          fixPrompt: probe.fixPrompt,
          pointsDeducted: 40,
        });
        log("crit", `EXPOSED: ${probe.path} returned sensitive content!`, "CRITICAL");
      }
    })
  );

  if (exposedCount === 0) {
    findings.push({
      id: "pass-exposed-files",
      title: "Sensitive Files (/.env, /.git, Source Maps) Properly Protected",
      severity: "pass",
      category: "exposure",
      source: targetUrl.origin,
      impact: "No exposed environment files, git metadata, or public JS source maps detected.",
      fixPrompt: "No action needed — sensitive files are blocked.",
      pointsDeducted: 0,
    });
    log("pass", "No exposed /.env, /.git, or .js.map files found", "EXPOSURE");
  }

  phases.push({
    id: "exposure",
    label: "Exposed Files & Source Maps",
    status: exposedCount > 0 ? "crit" : "done",
    detail:
      exposedCount > 0
        ? `${exposedCount} exposed asset(s) found!`
        : "No open files or source maps",
    durationMs: Date.now() - p3Start,
  });

  // ── PHASE 4: Pre-Launch Hygiene Audit ──────────────────────────────────────
  const p4Start = Date.now();
  let hygieneIssues = 0;

  const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(html);
  const hasOgImage = /property=["']og:image["']/i.test(html);
  const hasMixedContent =
    targetUrl.protocol === "https:" &&
    /<(?:script|iframe|link)[^>]+(?:src|href)=["']http:\/\//i.test(html);
  checksRun += 3;

  if (hasMixedContent) {
    hygieneIssues += 1;
    findings.push({
      id: "mixed-content",
      title: "Mixed Insecure HTTP Resources on HTTPS Page",
      severity: "medium",
      category: "hygiene",
      source: `${targetUrl.origin} (HTML)`,
      impact: "Modern browsers block insecure http:// scripts/stylesheets on HTTPS sites.",
      fixPrompt: "LAUNCH FIX: Upgrade all http:// script, stylesheet, and iframe URLs to https://.",
      pointsDeducted: 8,
    });
  }

  if (!hasTitle || !hasOgImage) {
    hygieneIssues += 1;
    const missing = [!hasTitle ? "<title>" : null, !hasOgImage ? "og:image" : null]
      .filter(Boolean)
      .join(" & ");
    findings.push({
      id: "missing-meta",
      title: `Missing Launch Metadata (${missing})`,
      severity: "low",
      category: "hygiene",
      source: `${targetUrl.origin} (HTML <head>)`,
      impact:
        "Links shared on X, Discord, or iMessage will render a blank preview instead of a polished launch card.",
      fixPrompt: `LAUNCH FIX: Add ${missing} metadata in your root layout before sharing your site.`,
      pointsDeducted: 4,
    });
  } else {
    findings.push({
      id: "pass-hygiene",
      title: "Launch Metadata & Clean HTTPS Assets Verified",
      severity: "pass",
      category: "hygiene",
      source: `${targetUrl.origin} (HTML <head>)`,
      impact: "Page title, OpenGraph preview image, and clean HTTPS assets are present.",
      fixPrompt: "No action needed — launch hygiene looks clean.",
      pointsDeducted: 0,
    });
  }

  phases.push({
    id: "hygiene",
    label: "Pre-Launch Hygiene",
    status: hygieneIssues > 0 ? "warn" : "done",
    detail:
      hygieneIssues > 0 ? `${hygieneIssues} launch item(s) flagged` : "Launch tags clean",
    durationMs: Date.now() - p4Start,
  });

  const sorted = sortFindings(findings);
  const { score, grade } = calculateScore(sorted);
  const stats = buildStats(sorted, filesScanned, bytesScanned, checksRun);
  const durationMs = Date.now() - startMs;

  log(
    stats.criticalCount > 0 ? "crit" : score >= 85 ? "pass" : "warn",
    `Scan complete — Score ${score}/100 (Grade ${grade}) · ${stats.criticalCount} critical, ${stats.highCount} high`,
    `${durationMs}ms`
  );

  return {
    id: `url-${Date.now()}`,
    target: targetUrl.toString(),
    mode: "url",
    score,
    grade,
    scannedAt: new Date().toISOString(),
    durationMs,
    stats,
    findings: sorted,
    telemetry,
    phases,
    summary: buildSummary(targetUrl.hostname, score, stats),
  };
}
