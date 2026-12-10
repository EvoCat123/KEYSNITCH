import { NextRequest, NextResponse } from "next/server";
import { scanGitHubRepo } from "@/lib/github-scanner";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`gh:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
      }
    );
  }

  let body: { repo?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body. Expected { repo: string }." },
      { status: 400 }
    );
  }

  if (typeof body.repo !== "string" || !body.repo.trim()) {
    return NextResponse.json(
      { error: "Missing 'repo' field in request body." },
      { status: 400 }
    );
  }

  try {
    const report = await scanGitHubRepo(body.repo);
    return NextResponse.json(report, {
      headers: { "X-RateLimit-Remaining": String(rl.remaining) },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to scan GitHub repository.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
