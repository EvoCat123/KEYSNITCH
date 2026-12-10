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

const USER_AGENT =
  "Mozilla/5.0 (compatible; KEYSNITCH/1.0; +https://github.com/EvoCat123/KEYSNITCH)";
const MAX_BUNDLES = 12;
const MAX_BUNDLE_BYTES = 1_500_000; // 1.5 MB per JS bundle
const FETCH_TIMEOUT_MS = 7500;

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

  // SSRF Guardrail: block localhost, loopback, link-local, and RFC1918 private IPs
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
    return await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept:
          "text/html,application/xhtml+xml,application/javascript,application/json,*/*;q=0.8",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function readTextCapped(
  res: Response,
  maxBytes = MAX_BUNDLE_BYTES
): Promise<{ text: string; bytes: number }> {
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    const sliced = text.slice(0, maxBytes);
    return { text: sliced, bytes: Buffer.byteLength(sliced, "utf8") };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      chunks.push(value);
      if (total >= maxBytes) {
        reader.cancel().catch(() => {});
        break;
      }
    }
  }

  const merged = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const space = merged.byteLength - offset;
    if (space <= 0) break;
    const toCopy = chunk.byteLength > space ? chunk.subarray(0, space) : chunk;
    merged.set(toCopy, offset);
    offset += toCopy.byteLength;
  }

  return {
    text: new TextDecoder("utf-8", { fatal: false }).decode(merged),
    bytes: merged.byteLength,
  };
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
      // Stick to same-origin or CDN chunks belonging to the site (skip Google Analytics / third-party trackers)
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

  // Also detect Next.js/Vite chunk references embedded inside inline JSON/HTML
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
  if (
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    head.includes("<head>") ||
    head.includes("<title>")
  ) {
    return true;
  }
  return false;
}

export async function scanLiveUrl(rawUrl: string): Promise<ScanReport> {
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

  // ── PHASE 1: Fetch primary HTML & audit HTTP security headers ──────────────
  const p1Start = Date.now();
  let mainRes: Response;
  try {
    mainRes = await fetchWithTimeout(targetUrl.toString());
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Connection failed";
    throw new Error(
      `Could not reach ${targetUrl.origin}: ${msg.includes("abort") ? "Timed out after 7.5s" : msg}`
    );
  }

  const finalUrl = new URL(mainRes.url || targetUrl.toString());
  const { text: html, bytes: htmlBytes } = await readTextCapped(mainRes, 1_000_000);
  filesScanned += 1;
  bytesScanned += htmlBytes;
  checksRun += 8;

  log(
    "info",
    `Primary document fetched (${formatBytes(htmlBytes)})`,
    `HTTP ${mainRes.status}`
  );

  // HTTPS Check
  if (finalUrl.protocol === "https:") {
    findings.push({
      id: "pass-https",
      title: "HTTPS / TLS Encryption Active",
      severity: "pass",
      category: "headers",
      source: finalUrl.origin,
      impact: "Traffic between visitors and your site is encrypted over HTTPS.",
      fixPrompt: "No action needed — HTTPS is active.",
      pointsDeducted: 0,
    });
    log("pass", "TLS / HTTPS transport verified", "HTTPS");
  } else {
    findings.push({
      id: "no-https",
      title: "Site Served Over Unencrypted HTTP",
      severity: "high",
      category: "headers",
      source: finalUrl.origin,
      impact:
        "Credentials, session cookies, and user data travel in plaintext and browsers mark your app as Not Secure.",
      fixPrompt:
        "SECURITY FIX: Enforce HTTPS redirects at your host (Vercel/Cloudflare/Netlify) and add a Strict-Transport-Security header.",
      pointsDeducted: 20,
    });
    log("crit", "Origin served over insecure HTTP", "NO-TLS");
  }

  // Security Headers Audit
  const h = mainRes.headers;
  const missingHeaders: string[] = [];
  if (!h.get("content-security-policy")) missingHeaders.push("Content-Security-Policy");
  if (!h.get("x-frame-options") && !(h.get("content-security-policy") || "").includes("frame-ancestors")) {
    missingHeaders.push("X-Frame-Options");
  }
  if (!h.get("x-content-type-options")) missingHeaders.push("X-Content-Type-Options");
  if (!h.get("strict-transport-security") && finalUrl.protocol === "https:") {
    missingHeaders.push("Strict-Transport-Security");
  }
  if (!h.get("referrer-policy")) missingHeaders.push("Referrer-Policy");

  if (missingHeaders.length >= 3) {
    findings.push({
      id: "missing-sec-headers",
      title: `Missing ${missingHeaders.length} Core Security Headers`,
      severity: "medium",
      category: "headers",
      source: `${finalUrl.origin} (HTTP Response Headers)`,
      snippet: `Missing: ${missingHeaders.join(", ")}`,
      impact:
        "Without CSP, HSTS, and clickjacking headers, browsers cannot stop invisible iframe attacks or injected XSS scripts.",
      fixPrompt: `SECURITY FIX: Add the missing HTTP security headers (${missingHeaders.join(", ")}) in next.config.ts headers() or vercel.json so every route returns safe defaults.`,
      pointsDeducted: 12,
    });
    log("warn", `Missing ${missingHeaders.length} security headers`, "HEADERS");
  } else if (missingHeaders.length > 0) {
    findings.push({
      id: "partial-sec-headers",
      title: `Minor Security Headers Missing (${missingHeaders.join(", ")})`,
      severity: "low",
      category: "headers",
      source: `${finalUrl.origin} (HTTP Response Headers)`,
      snippet: `Missing: ${missingHeaders.join(", ")}`,
      impact:
        "Adding these remaining headers hardens your app against XSS and MIME-sniffing attacks.",
      fixPrompt: `SECURITY FIX: Add ${missingHeaders.join(", ")} to your HTTP response headers in next.config.ts or vercel.json.`,
      pointsDeducted: 5,
    });
    log("warn", `Missing minor headers: ${missingHeaders.join(", ")}`, "HEADERS");
  } else {
    findings.push({
      id: "pass-headers",
      title: "Core HTTP Security Headers Present",
      severity: "pass",
      category: "headers",
      source: `${finalUrl.origin} (HTTP Response Headers)`,
      impact: "CSP, HSTS, X-Frame-Options, and MIME-sniffing protections are configured.",
      fixPrompt: "No action needed — core headers are set.",
      pointsDeducted: 0,
    });
    log("pass", "Core HTTP security headers present", "HEADERS");
  }

  // Wildcard CORS with credentials or exposed X-Powered-By
  const acao = h.get("access-control-allow-origin");
  const acac = h.get("access-control-allow-credentials");
  if (acao === "*" && acac === "true") {
    findings.push({
      id: "cors-wildcard-creds",
      title: "Wildcard CORS Combined With Credentials",
      severity: "high",
      category: "headers",
      source: `${finalUrl.origin} (CORS Headers)`,
      snippet: `Access-Control-Allow-Origin: * | Access-Control-Allow-Credentials: true`,
      impact:
        "Misconfigured CORS allows external sites to probe authenticated requests against your backend.",
      fixPrompt:
        "SECURITY FIX: Never combine Access-Control-Allow-Origin: * with credentials. Restrict CORS strictly to your exact production domain.",
      pointsDeducted: 16,
    });
  }

  const poweredBy = h.get("x-powered-by");
  if (poweredBy) {
    findings.push({
      id: "x-powered-by",
      title: `Server Tech Fingerprint Exposed (X-Powered-By: ${poweredBy})`,
      severity: "low",
      category: "hygiene",
      source: `${finalUrl.origin} (HTTP Response Headers)`,
      snippet: `X-Powered-By: ${poweredBy}`,
      impact:
        "Advertises your exact backend framework version to automated vulnerability scanners.",
      fixPrompt:
        "SECURITY FIX: Disable the X-Powered-By header (in Next.js set `poweredByHeader: false` in next.config.ts; in Express call `app.disable('x-powered-by')`).",
      pointsDeducted: 3,
    });
  }

  phases.push({
    id: "headers",
    label: "TLS & Security Headers",
    status:
      finalUrl.protocol !== "https:"
        ? "crit"
        : missingHeaders.length >= 3
          ? "warn"
          : "done",
    detail:
      missingHeaders.length === 0
        ? "All core headers set"
        : `${missingHeaders.length} missing header${missingHeaders.length > 1 ? "s" : ""}`,
    durationMs: Date.now() - p1Start,
  });

  // ── PHASE 2: JS Bundle Extraction & 25+ Secret Signature Sweep ─────────────
  const p2Start = Date.now();

  // Scan HTML itself for inline secrets & patterns
  findings.push(...scanContentForSecrets(html, `${finalUrl.pathname || "/"} (HTML)`, seenKeys));
  checksRun += 18;

  const scriptUrls = extractScriptUrls(html, finalUrl);
  log(
    "info",
    `Discovered ${scriptUrls.length} client JS bundle${scriptUrls.length === 1 ? "" : "s"}`,
    "BUNDLES"
  );

  const fetchedBundles: Array<{ url: string; pathLabel: string; text: string }> = [];

  await Promise.all(
    scriptUrls.map(async (sUrl) => {
      try {
        const res = await fetchWithTimeout(sUrl, 5500);
        if (!res.ok) return;
        const { text, bytes } = await readTextCapped(res, MAX_BUNDLE_BYTES);
        filesScanned += 1;
        bytesScanned += bytes;
        const u = new URL(sUrl);
        fetchedBundles.push({ url: sUrl, pathLabel: u.pathname, text });
      } catch {
        // Skip unreachable bundle cleanly
      }
    })
  );

  let secretsFoundCount = 0;
  for (const bundle of fetchedBundles) {
    const secretHits = scanContentForSecrets(bundle.text, bundle.pathLabel, seenKeys);
    secretsFoundCount += secretHits.length;
    findings.push(...secretHits);

    // Check dangerouslyAllowBrowser or hardcoded localhost in production bundles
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
          "Your production frontend initializes an AI SDK directly inside the browser, exposing credentials to anyone opening DevTools.",
        fixPrompt: `CRITICAL SECURITY FIX: Remove dangerouslyAllowBrowser: true from "${bundle.pathLabel}" and move all AI SDK calls to a server-side API route.`,
        pointsDeducted: 30,
      });
      secretsFoundCount += 1;
    }

    // Check production code patterns (skip noisy localhost matches inside huge React/Next framework chunks)
    const isFrameworkChunk = /(?:framework|webpack|polyfills|vendors|react-dom)/i.test(
      bundle.pathLabel
    );
    if (!isFrameworkChunk) {
      const codeHits = scanCodePatterns(bundle.text, bundle.pathLabel, false, seenRules).filter(
        (f) => f.id.startsWith("public-env-secret") || f.id.startsWith("localhost-leftover")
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
      `ALERT: ${secretsFoundCount} exposed secret/SDK leak${secretsFoundCount > 1 ? "s" : ""} detected in public JS!`,
      "CRITICAL"
    );
  }

  phases.push({
    id: "secrets",
    label: "JS Bundles & Secret Sweep",
    status: secretsFoundCount > 0 ? "crit" : "done",
    detail:
      secretsFoundCount > 0
        ? `${secretsFoundCount} leak${secretsFoundCount > 1 ? "s" : ""} in ${fetchedBundles.length} bundles`
        : `${fetchedBundles.length} bundles (${formatBytes(bytesScanned)}) clean`,
    durationMs: Date.now() - p2Start,
  });

  // ── PHASE 3: Public Source Maps & Exposed Sensitive Files (Safe Read-Only) ─
  const p3Start = Date.now();
  let exposedCount = 0;

  // Check up to 4 bundles for publicly downloadable .js.map source maps
  const mapCandidates = fetchedBundles.slice(0, 4).map((b) => {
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
      try {
        const res = await fetchWithTimeout(mapUrl, 3500);
        checksRun += 1;
        if (!res.ok) return;
        const ct = res.headers.get("content-type") || "";
        const { text } = await readTextCapped(res, 12_000);
        if (isLikelyHtmlSoft404(ct, text)) return;
        if (text.includes('"version"') && text.includes('"sources"')) {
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
              snippet: `HTTP 200 OK · Source map JSON downloadable (exposes original source code)`,
              impact:
                "Anyone can reconstruct your full un-minified TypeScript/React source code, internal comments, and hidden logic from DevTools.",
              fixPrompt:
                "SECURITY FIX: Disable public production source maps (`productionBrowserSourceMaps: false` in next.config.ts or `build: { sourcemap: false }` in vite.config.ts) and redeploy.",
              pointsDeducted: 16,
            });
            log("warn", `EXPOSED: Public source map at ${u.pathname}`, "HIGH");
          }
        }
      } catch {
        // Ignore timeout/network failure
      }
    })
  );

  // Safe Read-Only Probes for accidentally deployed sensitive files
  const sensitiveProbes: Array<{
    path: string;
    title: string;
    severity: "critical" | "high" | "medium";
    points: number;
    verify: (body: string) => boolean;
    impact: string;
    fixPrompt: string;
  }> = [
    {
      path: "/.env",
      title: "Publicly Downloadable /.env File",
      severity: "critical",
      points: 40,
      verify: (body) =>
        /^[A-Z][A-Z0-9_]{2,}\s*=.+/m.test(body) && !body.includes("<html"),
      impact:
        "Your raw environment variables file is publicly downloadable over HTTP, potentially exposing every production secret.",
      fixPrompt:
        "CRITICAL SECURITY FIX: Remove .env from your web root/public directory immediately, add .env* to .gitignore, move secrets to your host's Environment Variables settings, and rotate every key that was inside.",
    },
    {
      path: "/.env.local",
      title: "Publicly Downloadable /.env.local File",
      severity: "critical",
      points: 40,
      verify: (body) =>
        /^[A-Z][A-Z0-9_]{2,}\s*=.+/m.test(body) && !body.includes("<html"),
      impact:
        "Your local secrets file was deployed publicly and can be read by anyone on the internet.",
      fixPrompt:
        "CRITICAL SECURITY FIX: Delete .env.local from public deployment immediately, verify .gitignore ignores .env*, and rotate all contained secrets.",
    },
    {
      path: "/.git/config",
      title: "Publicly Accessible /.git/config Directory",
      severity: "critical",
      points: 35,
      verify: (body) =>
        body.includes("[core]") &&
        (body.includes("repositoryformatversion") || body.includes("[remote")),
      impact:
        "Exposing /.git lets attackers reconstruct your entire Git history, private source code, and old deleted secrets.",
      fixPrompt:
        "CRITICAL SECURITY FIX: Block all requests to /.git/* in your web server / reverse proxy config and redeploy cleanly without copying the .git directory.",
    },
    {
      path: "/swagger.json",
      title: "Public Unauthenticated API Schema (/swagger.json)",
      severity: "medium",
      points: 10,
      verify: (body) =>
        (body.includes('"openapi"') || body.includes('"swagger"')) &&
        body.includes('"paths"'),
      impact:
        "Publicly exposes your entire internal API surface, route parameters, and hidden admin endpoints to attackers.",
      fixPrompt:
        "SECURITY FIX: Restrict /swagger.json and API docs to development environments or require admin authentication in production.",
    },
  ];

  await Promise.all(
    sensitiveProbes.map(async (probe) => {
      try {
        const probeUrl = `${finalUrl.origin}${probe.path}`;
        const res = await fetchWithTimeout(probeUrl, 3500);
        checksRun += 1;
        if (!res.ok) return;
        const ct = res.headers.get("content-type") || "";
        const { text } = await readTextCapped(res, 16_000);
        if (isLikelyHtmlSoft404(ct, text)) return;
        if (probe.verify(text)) {
          exposedCount += 1;
          // Also scan the exposed file itself for secrets (redacted)
          const preview = text
            .split("\n")
            .slice(0, 3)
            .map((line) => line.replace(/(=)(.+)$/, "$1••••••••"))
            .join("\n");
          findings.push({
            id: `exposed-${probe.path.replace(/[^a-z0-9]/gi, "")}`,
            title: probe.title,
            severity: probe.severity,
            category: "exposure",
            source: probeUrl,
            snippet: preview || `HTTP 200 OK at ${probe.path}`,
            impact: probe.impact,
            fixPrompt: probe.fixPrompt,
            pointsDeducted: probe.points,
          });
          log("crit", `EXPOSED: ${probe.path} returned sensitive content!`, "CRITICAL");
        }
      } catch {
        // Blocked / unreachable — good!
      }
    })
  );

  // Check robots.txt for accidentally advertised secret/admin endpoints
  try {
    const robotsRes = await fetchWithTimeout(`${finalUrl.origin}/robots.txt`, 3000);
    checksRun += 1;
    if (robotsRes.ok) {
      const ct = robotsRes.headers.get("content-type") || "";
      const { text } = await readTextCapped(robotsRes, 12_000);
      if (!isLikelyHtmlSoft404(ct, text)) {
        const sensitiveDisallows = text
          .split("\n")
          .map((l) => l.trim())
          .filter((l) =>
            /^disallow:\s*\/.*(?:admin|debug|internal|secret|private|backup|staging)/i.test(
              l
            )
          );
        if (sensitiveDisallows.length > 0) {
          findings.push({
            id: "robots-sensitive-paths",
            title: "robots.txt Advertises Sensitive Admin/Internal Routes",
            severity: "low",
            category: "hygiene",
            source: `${finalUrl.origin}/robots.txt`,
            snippet: sensitiveDisallows.slice(0, 3).join("\n"),
            impact:
              "Attackers check robots.txt first as a roadmap to hidden admin and debug pages—make sure those routes enforce real server-side auth.",
            fixPrompt:
              "SECURITY FIX: Verify every sensitive route listed in robots.txt enforces strict server-side authentication, and remove internal debug paths from robots.txt.",
            pointsDeducted: 4,
          });
        }
      }
    }
  } catch {
    // Ignore
  }

  if (exposedCount === 0) {
    findings.push({
      id: "pass-exposed-files",
      title: "Sensitive Files (/.env, /.git, Source Maps) Properly Protected",
      severity: "pass",
      category: "exposure",
      source: finalUrl.origin,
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
        ? `${exposedCount} exposed asset${exposedCount > 1 ? "s" : ""} found!`
        : "No open files or source maps",
    durationMs: Date.now() - p3Start,
  });

  // ── PHASE 4: Pre-Launch Hygiene Audit ──────────────────────────────────────
  const p4Start = Date.now();
  let hygieneIssues = 0;

  const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(html);
  const hasOgImage = /property=["']og:image["']/i.test(html);
  const hasMixedContent =
    finalUrl.protocol === "https:" &&
    /<(?:script|iframe|link)[^>]+(?:src|href)=["']http:\/\//i.test(html);
  checksRun += 3;

  if (hasMixedContent) {
    hygieneIssues += 1;
    findings.push({
      id: "mixed-content",
      title: "Mixed Insecure HTTP Resources on HTTPS Page",
      severity: "medium",
      category: "hygiene",
      source: `${finalUrl.origin} (HTML)`,
      impact:
        "Modern browsers block insecure http:// scripts/stylesheets on HTTPS sites, breaking features for visitors.",
      fixPrompt:
        "LAUNCH FIX: Update all http:// script, stylesheet, and iframe URLs in your HTML/components to https://.",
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
      source: `${finalUrl.origin} (HTML <head>)`,
      impact:
        "Links shared on X, Discord, Slack, or iMessage will show a broken/blank preview card instead of a polished launch card.",
      fixPrompt: `LAUNCH FIX: Add ${missing} metadata in your root layout (Next.js metadata export or index.html <head>) before sharing your site.`,
      pointsDeducted: 4,
    });
  } else {
    findings.push({
      id: "pass-hygiene",
      title: "Launch Metadata & Clean HTTPS Assets Verified",
      severity: "pass",
      category: "hygiene",
      source: `${finalUrl.origin} (HTML <head>)`,
      impact: "Page title, OpenGraph preview image, and clean HTTPS asset links are present.",
      fixPrompt: "No action needed — launch hygiene looks clean.",
      pointsDeducted: 0,
    });
  }

  phases.push({
    id: "hygiene",
    label: "Pre-Launch Hygiene",
    status: hygieneIssues > 0 ? "warn" : "done",
    detail:
      hygieneIssues > 0
        ? `${hygieneIssues} launch item${hygieneIssues > 1 ? "s" : ""} flagged`
        : "Launch tags clean",
    durationMs: Date.now() - p4Start,
  });

  // ── Finalize Report ────────────────────────────────────────────────────────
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
    target: finalUrl.toString(),
    mode: "url",
    score,
    grade,
    scannedAt: new Date().toISOString(),
    durationMs,
    stats,
    findings: sorted,
    telemetry,
    phases,
    summary: buildSummary(finalUrl.hostname, score, stats),
  };
}
