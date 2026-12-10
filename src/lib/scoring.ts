import { Finding, Grade, ScanReport, ScanStats, Severity } from "./types";

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  pass: 4,
};

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const diff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (diff !== 0) return diff;
    return b.pointsDeducted - a.pointsDeducted;
  });
}

export function gradeFromScore(score: number): Grade {
  if (score >= 95) return "A+";
  if (score >= 85) return "A";
  if (score >= 72) return "B";
  if (score >= 58) return "C";
  if (score >= 42) return "D";
  return "F";
}

export function calculateScore(
  findings: Finding[],
  fixedIds?: Set<string>
): { score: number; grade: Grade } {
  let score = 100;
  let criticalRemaining = 0;

  for (const f of findings) {
    if (f.severity === "pass") continue;
    if (fixedIds && fixedIds.has(f.id)) continue;
    score -= f.pointsDeducted;
    if (f.severity === "critical") criticalRemaining++;
  }

  // Any active critical leak caps the score at 55 (Grade D/F territory)
  if (criticalRemaining > 0 && score > 55) {
    score = 55;
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return { score: clamped, grade: gradeFromScore(clamped) };
}

export function buildStats(
  findings: Finding[],
  filesScanned: number,
  bytesScanned: number,
  checksRun: number
): ScanStats {
  let criticalCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  let passCount = 0;

  for (const f of findings) {
    if (f.severity === "critical") criticalCount++;
    else if (f.severity === "high") highCount++;
    else if (f.severity === "medium") mediumCount++;
    else if (f.severity === "low") lowCount++;
    else passCount++;
  }

  return {
    filesScanned,
    bytesScanned,
    checksRun,
    criticalCount,
    highCount,
    mediumCount,
    lowCount,
    passCount,
  };
}

export function buildSummary(
  target: string,
  score: number,
  stats: ScanStats
): string {
  if (stats.criticalCount > 0) {
    return `${stats.criticalCount} critical exposure${stats.criticalCount > 1 ? "s" : ""} detected on ${target}. Do NOT share or launch until these are patched and leaked credentials are rotated.`;
  }
  if (stats.highCount > 0) {
    return `No active secret leaks caught, but ${stats.highCount} high-severity gap${stats.highCount > 1 ? "s" : ""} leave ${target} open to abuse or attack.`;
  }
  if (score >= 88) {
    return `Clean pre-flight profile for ${target}. Strong baseline posture with only minor hardening opportunities remaining.`;
  }
  return `Moderate security hygiene on ${target}. Patching the ${stats.mediumCount + stats.lowCount} flagged headers and hygiene items will push this above 90/100.`;
}

export function buildMasterFixPrompt(
  report: ScanReport,
  simulatedFixedIds?: Set<string>
): string {
  const actionable = report.findings.filter(
    (f) =>
      f.severity !== "pass" &&
      (!simulatedFixedIds || !simulatedFixedIds.has(f.id))
  );

  if (actionable.length === 0) {
    return `KEYSNITCH Audit for ${report.target}: All flagged issues are resolved. Keep all API secrets strictly in server-side environment variables and maintain security headers.`;
  }

  const lines = [
    `# KEYSNITCH Security Patch Request — ${report.target}`,
    `Current Score: ${report.score}/100 (Grade ${report.grade}) — ${actionable.length} issue(s) to fix.`,
    ``,
    `Apply the following security fixes cleanly without breaking existing functionality:`,
    ``,
  ];

  actionable.forEach((f, idx) => {
    lines.push(
      `## ${idx + 1}. [${f.severity.toUpperCase()}] ${f.title}`,
      `- Location: ${f.source}${f.line ? ` (line ${f.line})` : ""}`,
      `- Action: ${f.fixPrompt}`,
      ``
    );
  });

  lines.push(
    `After applying these fixes, list every modified file and remind me which compromised keys must be rotated in their provider dashboards.`
  );

  return lines.join("\n");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
