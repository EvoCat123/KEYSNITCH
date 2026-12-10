"use client";

import { useEffect, useRef } from "react";

interface RadarCanvasProps {
  status: "scanning" | "crit" | "warn" | "clean";
  blipCount?: number;
}

interface Blip {
  angle: number;
  dist: number;
  level: "crit" | "warn" | "pass";
  pulse: number;
}

export function RadarCanvas({ status, blipCount = 7 }: RadarCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 260;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.scale(dpr, dpr);

    const cx = size / 2;
    const cy = size / 2;
    const maxR = size / 2 - 14;

    const blips: Blip[] = Array.from({ length: blipCount }, (_, i) => ({
      angle: (i * 2.39996 + 0.6) % (Math.PI * 2),
      dist: 0.25 + ((i * 0.17) % 0.65),
      level: i % 3 === 0 ? "crit" : i % 3 === 1 ? "warn" : "pass",
      pulse: 0,
    }));

    let sweep = 0;
    let rafId = 0;

    const primaryColor =
      status === "crit"
        ? { r: 255, g: 42, b: 75 }
        : status === "warn"
          ? { r: 255, g: 176, b: 32 }
          : status === "clean"
            ? { r: 0, g: 229, b: 153 }
            : { r: 255, g: 42, b: 75 };

    const draw = () => {
      ctx.clearRect(0, 0, size, size);

      // Background subtle dark disk
      ctx.beginPath();
      ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(8, 9, 13, 0.9)";
      ctx.fill();

      // Concentric rings
      [0.25, 0.5, 0.75, 1].forEach((ratio) => {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * ratio, 0, Math.PI * 2);
        ctx.strokeStyle =
          ratio === 1
            ? `rgba(${primaryColor.r}, ${primaryColor.g}, ${primaryColor.b}, 0.28)`
            : "rgba(255, 255, 255, 0.065)";
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Crosshairs
      ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
      ctx.beginPath();
      ctx.moveTo(cx - maxR, cy);
      ctx.lineTo(cx + maxR, cy);
      ctx.moveTo(cx, cy - maxR);
      ctx.lineTo(cx, cy + maxR);
      ctx.stroke();

      // Sweep trailing wedge
      const wedgeSteps = 26;
      for (let i = 0; i < wedgeSteps; i++) {
        const a0 = sweep - (i / wedgeSteps) * 0.95;
        const a1 = sweep - ((i + 1) / wedgeSteps) * 0.95;
        const alpha = (1 - i / wedgeSteps) * 0.24;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, maxR, a1, a0);
        ctx.closePath();
        ctx.fillStyle = `rgba(${primaryColor.r}, ${primaryColor.g}, ${primaryColor.b}, ${alpha})`;
        ctx.fill();
      }

      // Sweep leading beam
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweep) * maxR, cy + Math.sin(sweep) * maxR);
      ctx.strokeStyle = `rgba(${primaryColor.r}, ${primaryColor.g}, ${primaryColor.b}, 0.9)`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Blips
      for (const b of blips) {
        const diff = ((sweep - b.angle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        if (diff < 0.09) {
          b.pulse = 1;
        } else {
          b.pulse *= 0.975;
        }

        const bx = cx + Math.cos(b.angle) * (maxR * b.dist);
        const by = cy + Math.sin(b.angle) * (maxR * b.dist);
        const col =
          b.level === "crit"
            ? "255, 42, 75"
            : b.level === "warn"
              ? "255, 176, 32"
              : "0, 229, 153";

        if (b.pulse > 0.05) {
          ctx.beginPath();
          ctx.arc(bx, by, 3 + (1 - b.pulse) * 14, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${col}, ${b.pulse * 0.55})`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(bx, by, 3, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${col}, ${0.22 + b.pulse * 0.78})`;
        ctx.fill();
      }

      // Center core dot
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${primaryColor.r}, ${primaryColor.g}, ${primaryColor.b})`;
      ctx.fill();

      sweep = (sweep + 0.048) % (Math.PI * 2);
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [status, blipCount]);

  return (
    <div className="relative flex items-center justify-center">
      <canvas ref={canvasRef} className="rounded-full" />
      <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-white/10" />
    </div>
  );
}
