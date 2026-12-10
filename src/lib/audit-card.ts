import { formatBytes } from "./scoring";
import { Grade, ScanReport } from "./types";

function colorForScore(score: number): string {
  if (score >= 85) return "#00E599";
  if (score >= 60) return "#FFB020";
  return "#FF2A4B";
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function downloadAuditCardPng(
  report: ScanReport,
  effectiveScore: number,
  effectiveGrade: Grade,
  simulatedCount: number
) {
  const width = 1200;
  const height = 630;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const accent = colorForScore(effectiveScore);

  // Pitch-black OLED background
  ctx.fillStyle = "#050507";
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid
  ctx.strokeStyle = "rgba(255,255,255,0.04)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Subtle ambient corner glow matching threat status
  const glow = ctx.createRadialGradient(960, 260, 20, 960, 260, 420);
  glow.addColorStop(0, `${accent}26`);
  glow.addColorStop(1, "rgba(5,5,7,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer card frame
  roundRect(ctx, 36, 36, width - 72, height - 72, 20);
  ctx.fillStyle = "rgba(11,12,16,0.92)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Brand header
  ctx.fillStyle = "#FF2A4B";
  ctx.beginPath();
  ctx.arc(84, 92, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#F4F6FA";
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("KEYSNITCH", 104, 102);

  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = "500 15px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText("PRE-FLIGHT SECURITY & LEAK AUDIT", 285, 100);

  // Target label
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = "600 14px ui-monospace, monospace";
  ctx.fillText("TARGET AUDITED", 78, 175);

  const displayTarget =
    report.target.length > 44
      ? `${report.target.slice(0, 41)}...`
      : report.target;
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 34px system-ui, -apple-system, sans-serif";
  ctx.fillText(displayTarget, 78, 222);

  // Summary line (wrapped cleanly)
  ctx.fillStyle = "#9BA3B4";
  ctx.font = "400 20px system-ui, -apple-system, sans-serif";
  const words = report.summary.split(" ");
  let line = "";
  let lineY = 272;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 640) {
      ctx.fillText(line, 78, lineY);
      line = w;
      lineY += 29;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, 78, lineY);

  // Severity metric boxes
  const metrics = [
    { label: "CRITICAL", value: String(report.stats.criticalCount), color: "#FF2A4B" },
    { label: "HIGH", value: String(report.stats.highCount), color: "#FFB020" },
    {
      label: "MED / LOW",
      value: String(report.stats.mediumCount + report.stats.lowCount),
      color: "#F4F6FA",
    },
    { label: "PASSED", value: String(report.stats.passCount), color: "#00E599" },
  ];

  metrics.forEach((m, i) => {
    const bx = 78 + i * 165;
    const by = 390;
    roundRect(ctx, bx, by, 148, 108, 12);
    ctx.fillStyle = "rgba(255,255,255,0.03)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.font = "600 12px ui-monospace, monospace";
    ctx.fillText(m.label, bx + 18, by + 32);

    ctx.fillStyle = m.color;
    ctx.font = "700 42px ui-monospace, monospace";
    ctx.fillText(m.value, bx + 18, by + 84);
  });

  // Right-side score ring
  const cx = 955;
  const cy = 295;
  const radius = 122;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 14;
  ctx.stroke();

  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + (Math.PI * 2 * effectiveScore) / 100;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, endAngle);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 14;
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 76px ui-monospace, monospace";
  ctx.fillText(String(effectiveScore), cx, cy + 12);

  ctx.fillStyle = accent;
  ctx.font = "700 26px ui-monospace, monospace";
  ctx.fillText(`GRADE ${effectiveGrade}`, cx, cy + 56);

  if (simulatedCount > 0) {
    ctx.fillStyle = "#00E599";
    ctx.font = "600 14px ui-monospace, monospace";
    ctx.fillText(`(${simulatedCount} FIXES SIMULATED)`, cx, cy + 162);
  }
  ctx.textAlign = "left";

  // Footer telemetry strip
  ctx.fillStyle = "rgba(255,255,255,0.38)";
  ctx.font = "500 14px ui-monospace, monospace";
  ctx.fillText(
    `FILES: ${report.stats.filesScanned}   ·   PAYLOAD: ${formatBytes(report.stats.bytesScanned)}   ·   CHECKS: ${report.stats.checksRun}   ·   TIME: ${report.durationMs}ms`,
    78,
    555
  );

  const link = document.createElement("a");
  const safeName = report.target.replace(/[^a-z0-9]+/gi, "-").slice(0, 32);
  link.download = `keysnitch-${safeName}-${effectiveGrade}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}
