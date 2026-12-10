import { scanLiveUrlClient } from "./browser-url-scanner";
import { scanGitHubRepo } from "./github-scanner";
import { ScanReport, VsBattleReport } from "./types";

function isGitHubRepoTarget(input: string): boolean {
  const trimmed = input.trim();
  if (/^https?:\/\/(?:www\.)?github\.com\/[^/]+\/[^/]+/i.test(trimmed)) {
    return true;
  }
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) {
    return true;
  }
  return false;
}

async function scanAutoTarget(target: string): Promise<ScanReport> {
  if (isGitHubRepoTarget(target)) {
    return scanGitHubRepo(target);
  }
  return scanLiveUrlClient(target);
}

export async function runVsBattleClient(
  targetA: string,
  targetB: string
): Promise<VsBattleReport> {
  const startMs = Date.now();
  const [reportA, reportB] = await Promise.all([
    scanAutoTarget(targetA),
    scanAutoTarget(targetB),
  ]);

  const scoreDelta = Math.abs(reportA.score - reportB.score);
  let winner: "A" | "B" | "tie" = "tie";
  if (reportA.score > reportB.score) winner = "A";
  else if (reportB.score > reportA.score) winner = "B";
  else if (reportA.stats.criticalCount < reportB.stats.criticalCount) winner = "A";
  else if (reportB.stats.criticalCount < reportA.stats.criticalCount) winner = "B";

  let verdict = `Dead heat — both scored ${reportA.score}/100 (Grade ${reportA.grade}).`;
  if (winner === "A") {
    verdict = `${reportA.target} wins by ${scoreDelta} pts (${reportA.score} vs ${reportB.score}).`;
  } else if (winner === "B") {
    verdict = `${reportB.target} wins by ${scoreDelta} pts (${reportB.score} vs ${reportA.score}).`;
  }

  return {
    id: `vs-${Date.now()}`,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startMs,
    winner,
    scoreDelta,
    verdict,
    reportA,
    reportB,
  };
}
