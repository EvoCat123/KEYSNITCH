import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "KEYSNITCH Backend API",
    version: "1.0.0",
    endpoints: [
      { method: "GET", path: "/api/health" },
      { method: "GET", path: "/api/scan/demo" },
      { method: "POST", path: "/api/scan/url", body: { url: "https://example.com" } },
      { method: "POST", path: "/api/scan/github", body: { repo: "owner/repo" } },
      {
        method: "POST",
        path: "/api/scan/vs",
        body: { targetA: "https://site-a.com", targetB: "https://site-b.com" },
      },
    ],
  });
}
