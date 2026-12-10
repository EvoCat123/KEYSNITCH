import {
  buildStats,
  buildSummary,
  calculateScore,
  formatBytes,
  sortFindings,
} from "./scoring";
import { scanCodePatterns, scanContentForSecrets } from "./signatures";
import {
  Finding,
  FolderFileInput,
  ScanPhase,
  ScanReport,
  TelemetryEvent,
} from "./types";

const MAX_LOCAL_FILES = 120;
const MAX_LOCAL_FILE_BYTES = 350_000;

const IGNORED_DIRS = [
  "node_modules/",
  ".git/",
  ".next/",
  "dist/",
  "build/",
  "out/",
  ".venv/",
  "__pycache__/",
];

export function shouldScanLocalPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  if (IGNORED_DIRS.some((dir) => normalized.includes(dir))) return false;
  if (
    normalized.endsWith("package-lock.json") ||
    normalized.endsWith("yarn.lock") ||
    normalized.endsWith("pnpm-lock.yaml") ||
    normalized.endsWith(".min.js")
  ) {
    return false;
  }
  const base = normalized.split("/").pop() || "";
  if (
    base.startsWith(".env") ||
    base.endsWith(".pem") ||
    base.endsWith(".key")
  ) {
    return true;
  }
  return /\.(?:ts|tsx|js|jsx|mjs|cjs|py|json|yml|yaml|sql|toml|html)$/i.test(
    base
  );
}

/**
 * 100% browser-safe private scanner for local project folders.
 * Private code never leaves the user's device.
 */
export function scanLocalFiles(
  files: FolderFileInput[],
  projectName = "Local Project"
): ScanReport {
  const startMs = Date.now();
  const findings: Finding[] = [];
  const telemetry: TelemetryEvent[] = [];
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
    const sec = ((Date.now() - startMs) / 1000).toFixed(2).padStart(5, "0");
    telemetry.push({
      id: `tel-${telemetry.length + 1}`,
      timestamp: `00:${sec}`,
      level,
      message,
      meta,
    });
  };

  log("info", `Private in-browser scan started for "${projectName}"`, "LOCAL");

  const validFiles = files
    .filter((f) => shouldScanLocalPath(f.path))
    .slice(0, MAX_LOCAL_FILES);

  let hasGitignoreEnvProtection = false;
  const gitignoreFile = files.find((f) =>
    f.path.replace(/\\/g, "/").endsWith(".gitignore")
  );
  if (gitignoreFile && /\.env/m.test(gitignoreFile.content)) {
    hasGitignoreEnvProtection = true;
  }

  let secretCount = 0;
  let codeCount = 0;

  for (const file of validFiles) {
    const content = file.content.slice(0, MAX_LOCAL_FILE_BYTES);
    const size = file.size ?? content.length;
    filesScanned += 1;
    bytesScanned += size;
    checksRun += 25;

    const base = file.path.split("/").pop()?.toLowerCase() || "";

    // Warn if .env exists locally without .gitignore ignoring .env
    if (base.startsWith(".env") && !base.includes("example") && !hasGitignoreEnvProtection) {
      findings.push({
        id: `env-not-gitignored-${findings.length + 1}`,
        title: `${file.path} Present Without .env Rule in .gitignore`,
        severity: "high",
        category: "exposure",
        source: file.path,
        impact:
          "Your next `git add . && git push` will accidentally publish this .env file and all secrets inside it to GitHub.",
        fixPrompt: `SECURITY FIX: Add ".env*" (and keep ".env.example") to your root .gitignore file immediately before committing.`,
        pointsDeducted: 20,
      });
    }

    // For local scans, don't flag secrets inside a properly gitignored .env as leaked
    const isSafeLocalEnv = base.startsWith(".env") && hasGitignoreEnvProtection;
    if (!isSafeLocalEnv) {
      const secretHits = scanContentForSecrets(content, file.path, seenKeys);
      secretCount += secretHits.length;
      findings.push(...secretHits);
    }

    const isApiRoute =
      /(?:^|\/)api\/.+\.(?:ts|js|py)$/i.test(file.path) ||
      /route\.(?:ts|js)$/i.test(file.path);
    const codeHits = scanCodePatterns(content, file.path, isApiRoute, seenRules);
    codeCount += codeHits.length;
    findings.push(...codeHits);
  }

  if (secretCount === 0) {
    findings.push({
      id: "pass-local-secrets",
      title: "Zero Hardcoded Secrets in Tracked Source Files",
      severity: "pass",
      category: "secret",
      source: `${filesScanned} local files scanned`,
      impact: "No hardcoded API keys or database passwords found in your source files.",
      fixPrompt: "No action needed — source files are clean.",
      pointsDeducted: 0,
    });
    log(
      "pass",
      `Swept ${filesScanned} local files (${formatBytes(bytesScanned)}) — 0 hardcoded secrets`,
      "SECRETS"
    );
  } else {
    log("crit", `Found ${secretCount} hardcoded secret${secretCount > 1 ? "s" : ""} in source code!`, "CRITICAL");
  }

  if (codeCount === 0) {
    findings.push({
      id: "pass-local-code",
      title: "No High-Risk AI Code Patterns Flagged",
      severity: "pass",
      category: "code",
      source: `${filesScanned} local files`,
      impact: "No XSS sinks, eval(), SQL interpolation, or unprotected AI routes detected.",
      fixPrompt: "No action needed.",
      pointsDeducted: 0,
    });
  }

  const sorted = sortFindings(findings);
  const { score, grade } = calculateScore(sorted);
  const stats = buildStats(sorted, filesScanned, bytesScanned, checksRun);
  const durationMs = Math.max(12, Date.now() - startMs);

  const phases: ScanPhase[] = [
    {
      id: "index",
      label: "Local Workspace Indexing (100% Private)",
      status: "done",
      detail: `${filesScanned} files (${formatBytes(bytesScanned)})`,
      durationMs: Math.round(durationMs * 0.25),
    },
    {
      id: "secrets",
      label: "25+ Secret Signatures & .gitignore Check",
      status: secretCount > 0 ? "crit" : "done",
      detail: secretCount > 0 ? `${secretCount} secret leak(s)` : "Clean",
      durationMs: Math.round(durationMs * 0.4),
    },
    {
      id: "code",
      label: "AI-Code Vulnerability Audit",
      status: codeCount > 0 ? "warn" : "done",
      detail: codeCount > 0 ? `${codeCount} code issue(s)` : "Clean",
      durationMs: Math.round(durationMs * 0.35),
    },
  ];

  log(
    stats.criticalCount > 0 ? "crit" : score >= 85 ? "pass" : "warn",
    `Local scan finished — Score ${score}/100 (Grade ${grade})`,
    `${durationMs}ms`
  );

  return {
    id: `local-${Date.now()}`,
    target: projectName,
    mode: "folder",
    score,
    grade,
    scannedAt: new Date().toISOString(),
    durationMs,
    stats,
    findings: sorted,
    telemetry,
    phases,
    summary: buildSummary(projectName, score, stats),
  };
}

/**
 * Convenience wrapper for browser <input type="file" webkitdirectory /> FileList
 */
export async function scanBrowserFileList(
  fileList: FileList | File[]
): Promise<ScanReport> {
  const list = Array.from(fileList);
  const firstRel =
    (list[0] as File & { webkitRelativePath?: string })?.webkitRelativePath ||
    "";
  const projectName = firstRel.includes("/")
    ? firstRel.split("/")[0]
    : "Dropped Folder";

  const candidateFiles = list
    .map((file) => ({
      file,
      path:
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name,
    }))
    .filter(({ path, file }) => {
      if (file.size > MAX_LOCAL_FILE_BYTES) return false;
      return shouldScanLocalPath(path) || path.endsWith(".gitignore");
    })
    .slice(0, MAX_LOCAL_FILES + 5);

  const loaded: FolderFileInput[] = await Promise.all(
    candidateFiles.map(async ({ file, path }) => ({
      path,
      content: await file.text(),
      size: file.size,
    }))
  );

  return scanLocalFiles(loaded, projectName);
}
