import { NextResponse } from "next/server";
import { createVulnerableDemoReport } from "@/lib/demo-report";

export async function GET() {
  return NextResponse.json(createVulnerableDemoReport());
}
