import {
  buildStats,
  buildSummary,
  calculateScore,
  formatBytes,
  sortFindings,
} from "./scoring";
import { scanCodePatterns, scanContentForSecrets } from "./signatures";
import { Finding, ScanPhase, ScanReport, TelemetryEvent } from "./types";

const MAX_REPO_FILES = 35;
const MAX_FILE_SIZE_BYTES = 250_000;

interface GitTreeItem {
  path: string;
  type: "blob" | "tree";
  size?: number;
}

export function parseGitHubRepoInput(input: string): {
  owner: string;
  repo: string;
  branch?: string;
} {
  const cleaned = input.trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!cleaned) {
    throw new Error("Enter a public GitHub repo (e.g. owner/repo or https://github.com/owner/repo).");
  }

  // Full URL: https://github.com/owner/repo(/tree/branch)
  const urlMatch = cleaned.match(
    /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/tree\/([^/]+))?/i
  );
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2], branch: urlMatch[3] };
  }

  // Shorthand: owner/repo
  const shortMatch = cleaned.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2] };
  }

  throw new Error(
    "Invalid GitHub repository format. Use owner/repo or https://github.com/owner/repo."
  );
}

function githubHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "KEYSNITCH/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

function isSensitiveCommittedFile(path: string): boolean {
  const base = path.split("/").pop()?.toLowerCase() || "";
  if (
    base === ".env" ||
    base === ".env.local" ||
    base === ".env.production" ||
    base === ".env.development" ||
    base === "id_rsa" ||
    base === "id_ed25519" ||
    base === "serviceaccountkey.json" ||
    base.endsWith(".pem") ||
    base.endsWith(".key")
  ) {
    return true;
  }
  return false;
}

function isScannableCodeFile(path: string): boolean {
  const lower = path.toLowerCase();
  if (
    lower.includes("node_modules/") ||
    lower.includes(".next/") ||
    lower.includes("dist/") ||
    lower.includes("build/") ||
    lower.includes("package-lock.json") ||
    lower.includes("yarn.lock") ||
    lower.includes("pnpm-lock.yaml") ||
    lower.endsWith(".min.js") ||
    lower.endsWith(".svg") ||
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".woff2")
  ) {
    return false;
  }
  if (isSensitiveCommittedFile(path)) return true;
  return /\.(?:ts|tsx|js|jsx|mjs|cjs|py|json|env|yml|yaml|sql|toml)$/i.test(lower);
}

function filePriority(path: string): number {
  const lower = path.toLowerCase();
  if (isSensitiveCommittedFile(path)) return 0;
  if (lower.includes("/api/") || lower.startsWith("api/")) return 1;
  if (
    lower.includes("next.config") ||
    lower.includes("vite.config") ||
    lower.includes("vercel.json") ||
    lower === "package.json"
  ) {
    return 2;
  }
  if (/(?:auth|supabase|firebase|stripe|openai|anthropic|db|client|server)/i.test(lower)) {
    return 3;
  }
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".py")) {
    return 4;
  }
  return 5;
}

function formatElapsed(startMs: number): string {
  const sec = (Date.now() - startMs) / 1000;
  const mins = Math.floor(sec / 60);
  const rem = (sec % 60).toFixed(2).padStart(5, "0");
  return `${String(mins).padStart(2, "0")}:${rem}`;
}

export async function scanGitHubRepo(repoInput: string): Promise<ScanReport> {
  const startMs = Date.now();
  const { owner, repo, branch: requestedBranch } = parseGitHubRepoInput(repoInput);
  const slug = `${owner}/${repo}`;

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

  log("info", `Connecting to github.com/${slug}`, "GITHUB");

  // ── PHASE 1: Fetch repo metadata & file tree ──────────────────────────────
  const p1Start = Date.now();
  const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
    headers: githubHeaders(),
  });

  if (repoRes.status === 404) {
    throw new Error(
      `Repository "${slug}" not found or is private. For private repos, use Local Folder Drop.`
    );
  }
  if (repoRes.status === 403) {
    throw new Error(
      "GitHub API rate limit reached for unauthenticated requests. Try again shortly or use Local Folder Drop."
    );
  }
  if (!repoRes.ok) {
    throw new Error(`GitHub API error (HTTP ${repoRes.status}) while loading ${slug}.`);
  }

  const repoMeta = (await repoRes.json()) as {
    default_branch?: string;
    private?: boolean;
  };
  const branch = requestedBranch || repoMeta.default_branch || "main";

  const treeRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers: githubHeaders() }
  );

  if (!treeRes.ok) {
    throw new Error(`Could not list repository tree for ${slug}@${branch}.`);
  }

  const treeJson = (await treeRes.json()) as { tree?: GitTreeItem[] };
  const blobs = (treeJson.tree || []).filter((item) => item.type === "blob");
  log("info", `Indexed ${blobs.length} files on branch "${branch}"`, "TREE");

  // Check for committed sensitive files immediately from the tree
  const committedSensitive = blobs.filter((b) => isSensitiveCommittedFile(b.path));
  for (const item of committedSensitive) {
    findings.push({
      id: `committed-secret-file-${findings.length + 1}`,
      title: `Sensitive Secret File Committed to Git (${item.path})`,
      severity: "critical",
      category: "exposure",
      source: item.path,
      snippet: `Committed publicly in ${slug}@${branch}`,
      impact:
        "Anyone on GitHub can read this file (and its entire Git history) in seconds—automated bots scrape public repos for .env and .pem files continuously.",
      fixPrompt: `CRITICAL SECURITY FIX: Remove "${item.path}" from Git tracking (git rm --cached "${item.path}"), add it to .gitignore, rotate EVERY credential that was inside it, and purge it from Git history.`,
      pointsDeducted: 38,
    });
    log("crit", `EXPOSED IN GIT: ${item.path}`, "CRITICAL");
  }
  checksRun += blobs.length;

  phases.push({
    id: "tree",
    label: "Repository Tree & Committed Secrets",
    status: committedSensitive.length > 0 ? "crit" : "done",
    detail:
      committedSensitive.length > 0
        ? `${committedSensitive.length} sensitive file${committedSensitive.length > 1 ? "s" : ""} in Git!`
        : `${blobs.length} files indexed cleanly`,
    durationMs: Date.now() - p1Start,
  });

  // ── PHASE 2: Fetch & Scan Prioritized Source Files ─────────────────────────
  const p2Start = Date.now();
  const targets = blobs
    .filter(
      (b) =>
        isScannableCodeFile(b.path) && (b.size ?? 0) <= MAX_FILE_SIZE_BYTES
    )
    .sort((a, b) => filePriority(a.path) - filePriority(b.path))
    .slice(0, MAX_REPO_FILES);

  let secretCount = 0;
  let codeVulnCount = 0;

  // Fetch raw files in parallel batches of 8
  const BATCH_SIZE = 8;
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (item) => {
        try {
          const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${item.path
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`;
          const res = await fetch(rawUrl, {
            headers: { "User-Agent": "KEYSNITCH/1.0" },
          });
          if (!res.ok) return;
          const text = await res.text();
          filesScanned += 1;
          bytesScanned += Buffer.byteLength(text, "utf8");
          checksRun += 25;

          const secretHits = scanContentForSecrets(text, item.path, seenKeys);
          secretCount += secretHits.length;
          findings.push(...secretHits);

          const isApiRoute =
            /(?:^|\/)api\/.+\.(?:ts|js|py)$/i.test(item.path) ||
            /route\.(?:ts|js)$/i.test(item.path);
          const codeHits = scanCodePatterns(text, item.path, isApiRoute, seenRules);
          codeVulnCount += codeHits.length;
          findings.push(...codeHits);

          // Check next.config for public source maps enabled
          if (/next\.config\./i.test(item.path) && /productionBrowserSourceMaps\s*:\s*true/.test(text)) {
            findings.push({
              id: "next-sourcemaps-enabled",
              title: "Production Source Maps Enabled in next.config",
              severity: "high",
              category: "exposure",
              source: item.path,
              snippet: "productionBrowserSourceMaps: true",
              impact:
                "Ships your full original source code to every browser visitor.",
              fixPrompt: `SECURITY FIX: Set productionBrowserSourceMaps: false inside "${item.path}".`,
              pointsDeducted: 15,
            });
          }
        } catch {
          // Skip failed file fetch
        }
      })
    );
  }

  if (secretCount === 0 && committedSensitive.length === 0) {
    findings.push({
      id: "pass-repo-secrets",
      title: "No Hardcoded API Keys or Committed .env Files Found",
      severity: "pass",
      category: "secret",
      source: `${filesScanned} files scanned in ${slug}`,
      impact: "No active provider credentials or committed .env files matched.",
      fixPrompt: "No action needed — secrets posture looks clean.",
      pointsDeducted: 0,
    });
    log(
      "pass",
      `Scanned ${filesScanned} files (${formatBytes(bytesScanned)}) — 0 hardcoded keys`,
      "SECRETS"
    );
  } else {
    log(
      "crit",
      `Detected ${secretCount} hardcoded key${secretCount === 1 ? "" : "s"} across repository files`,
      "CRITICAL"
    );
  }

  phases.push({
    id: "secrets",
    label: "Hardcoded Secret Scan",
    status: secretCount > 0 ? "crit" : "done",
    detail:
      secretCount > 0
        ? `${secretCount} hardcoded secret${secretCount > 1 ? "s" : ""} found`
        : `${filesScanned} files (${formatBytes(bytesScanned)}) clean`,
    durationMs: Date.now() - p2Start,
  });

  if (codeVulnCount === 0) {
    findings.push({
      id: "pass-code-patterns",
      title: "Zero High-Risk AI Code Traps Detected",
      severity: "pass",
      category: "code",
      source: `${filesScanned} source files`,
      impact:
        "No SQL interpolation, eval(), unsafe NEXT_PUBLIC_ secret prefixes, or unprotected AI routes flagged.",
      fixPrompt: "No action needed — code patterns look solid.",
      pointsDeducted: 0,
    });
    log("pass", "Static code audit passed with 0 risky patterns", "CODE");
  } else {
    log("warn", `Flagged ${codeVulnCount} risky code pattern${codeVulnCount === 1 ? "" : "s"}`, "CODE");
  }

  phases.push({
    id: "code",
    label: "AI-Code Vulnerability Audit",
    status: codeVulnCount > 0 ? "warn" : "done",
    detail:
      codeVulnCount > 0
        ? `${codeVulnCount} pattern${codeVulnCount > 1 ? "s" : ""} flagged`
        : "No risky patterns caught",
    durationMs: Date.now() - p2Start,
  });

  const sorted = sortFindings(findings);
  const { score, grade } = calculateScore(sorted);
  const stats = buildStats(sorted, filesScanned, bytesScanned, checksRun);
  const durationMs = Date.now() - startMs;

  log(
    stats.criticalCount > 0 ? "crit" : score >= 85 ? "pass" : "warn",
    `Repo audit complete — Score ${score}/100 (Grade ${grade})`,
    `${durationMs}ms`
  );

  return {
    id: `gh-${Date.now()}`,
    target: `https://github.com/${slug}`,
    mode: "github",
    score,
    grade,
    scannedAt: new Date().toISOString(),
    durationMs,
    stats,
    findings: sorted,
    telemetry,
    phases,
    summary: buildSummary(slug, score, stats),
  };
}
