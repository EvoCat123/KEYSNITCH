"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Activity, CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { RadarCanvas } from "./RadarCanvas";

interface ScanTheaterProps {
  targetLabel: string;
  modeLabel: string;
  isVsMode?: boolean;
}

const LIVE_STEPS = [
  { label: "Resolving target origin & TLS handshake", tag: "TLS" },
  { label: "Auditing HTTP security headers & CORS posture", tag: "HEADERS" },
  { label: "Extracting client JS bundles & source files", tag: "ASSETS" },
  { label: "Sweeping 18+ secret signatures & Supabase JWTs", tag: "SECRETS" },
  { label: "Probing /.env, /.git, and public .js.map files", tag: "EXPOSURE" },
  { label: "Compiling threat score & AI fix prompts", tag: "REPORT" },
];

export function ScanTheater({
  targetLabel,
  modeLabel,
  isVsMode = false,
}: ScanTheaterProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const started = performance.now();
    const timer = setInterval(() => {
      setElapsedMs(Math.round(performance.now() - started));
    }, 50);

    const stepTimer = setInterval(() => {
      setStepIdx((prev) => (prev < LIVE_STEPS.length - 1 ? prev + 1 : prev));
    }, 520);

    return () => {
      clearInterval(timer);
      clearInterval(stepTimer);
    };
  }, []);

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-4xl rounded-2xl border border-white/10 bg-[#0B0C10]/95 p-6 sm:p-8 shadow-[0_0_80px_rgba(255,42,75,0.08)] backdrop-blur-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-crimson opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-crimson" />
          </span>
          <span className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-crimson">
            {isVsMode ? "LIVE 1V1 HEAD-TO-HEAD AUDIT" : `ACTIVE ${modeLabel} SWEEP`}
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs text-white/50">
          <Activity className="h-3.5 w-3.5 text-crimson" />
          <span>{(elapsedMs / 1000).toFixed(2)}s</span>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 items-center gap-8 md:grid-cols-[280px_1fr]">
        <div className="flex flex-col items-center">
          <RadarCanvas status="scanning" blipCount={9} />
          <div className="mt-4 w-full truncate rounded-lg border border-white/[0.08] bg-black/50 px-3 py-2 text-center font-mono text-xs text-white/80">
            {targetLabel}
          </div>
        </div>

        <div className="space-y-3">
          <div className="mb-2 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-white/40">
            <span>Telemetry Pipeline</span>
            <span>
              Phase {stepIdx + 1}/{LIVE_STEPS.length}
            </span>
          </div>

          {LIVE_STEPS.map((step, i) => {
            const done = i < stepIdx;
            const active = i === stepIdx;
            return (
              <motion.div
                key={step.tag}
                initial={{ opacity: 0.35, x: -6 }}
                animate={{
                  opacity: done || active ? 1 : 0.32,
                  x: 0,
                }}
                transition={{ duration: 0.25 }}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 font-mono text-xs transition-colors ${
                  active
                    ? "border-crimson/40 bg-crimson/[0.08] text-white"
                    : done
                      ? "border-emerald/20 bg-emerald/[0.04] text-white/80"
                      : "border-white/[0.06] bg-white/[0.015] text-white/40"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald" />
                  ) : active ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-crimson" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 shrink-0 text-white/25" />
                  )}
                  <span className="truncate">{step.label}</span>
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wider ${
                    active
                      ? "bg-crimson/20 text-crimson"
                      : done
                        ? "bg-emerald/15 text-emerald"
                        : "bg-white/5 text-white/30"
                  }`}
                >
                  {step.tag}
                </span>
              </motion.div>
            );
          })}
        </div>
      </div>
    </motion.section>
  );
}
