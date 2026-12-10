import { NextRequest, NextResponse } from "next/server";
import { scanGitHubRepo } from "@/lib/github-scanner";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { ScanReport, VsBattleReport } from "@/lib/types";
import { scanLiveUrl } from "@/lib/url-scanner";

export const runtime = "nodejs";
export const maxDuration = 30;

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
  return scanLiveUrl(target);
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`vs:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
      }
    );
  }

  let body: { targetA?: unknown; targetB?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body. Expected { targetA: string, targetB: string }." },
      { status: 400 }
    );
  }

  if (
    typeof body.targetA !== "string" ||
    !body.targetA.trim() ||
    typeof body.targetB !== "string" ||
    !body.targetB.trim()
  ) {
    return NextResponse.json(
      { error: "Both 'targetA' and 'targetB' are required for VS Mode." },
      { status: 400 }
    );
  }

  const startMs = Date.now();
  try {
    const [reportA, reportB] = await Promise.all([
      scanAutoTarget(body.targetA),
      scanAutoTarget(body.targetB),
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

    const battle: VsBattleReport = {
      id: `vs-${Date.now()}`,
      scannedAt: new Date().toISOString(),
      durationMs: Date.now() - startMs,
      winner,
      scoreDelta,
      verdict,
      reportA,
      reportB,
    };

    return NextResponse.json(battle, {
      headers: { "X-RateLimit-Remaining": String(rl.remaining) },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to complete VS scan.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
