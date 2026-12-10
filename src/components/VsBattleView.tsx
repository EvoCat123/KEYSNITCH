"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Crown, RotateCcw, Swords } from "lucide-react";
import { formatBytes } from "@/lib/scoring";
import { soundEngine } from "@/lib/sound";
import { VsBattleReport } from "@/lib/types";
import { ReportView } from "./ReportView";
import { ScoreGauge } from "./ScoreGauge";

interface VsBattleViewProps {
  battle: VsBattleReport;
  onReset: () => void;
}

export function VsBattleView({ battle, onReset }: VsBattleViewProps) {
  const [inspecting, setInspecting] = useState<"A" | "B">(
    battle.winner === "B" ? "B" : "A"
  );

  const sides: Array<{
    key: "A" | "B";
    label: string;
    report: VsBattleReport["reportA"];
    isWinner: boolean;
  }> = [
    {
      key: "A",
      label: "CONTENDER A",
      report: battle.reportA,
      isWinner: battle.winner === "A",
    },
    {
      key: "B",
      label: "CONTENDER B",
      report: battle.reportB,
      isWinner: battle.winner === "B",
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full space-y-6"
    >
      {/* Winner Verdict Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/12 bg-[#0B0C10] px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-crimson/35 bg-crimson/15 text-crimson">
            <Swords className="h-5 w-5" />
          </div>
          <div>
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-crimson">
              1V1 SECURITY SHOWDOWN VERDICT · {battle.durationMs}ms
            </div>
            <div className="text-base font-bold text-white sm:text-lg">
              {battle.verdict}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.tick();
            onReset();
          }}
          className="flex items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white/80 hover:border-white/25 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          NEW 1V1
        </button>
      </div>

      {/* Head-to-Head Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {sides.map(({ key, label, report, isWinner }) => {
          const active = inspecting === key;
          return (
            <div
              key={key}
              onClick={() => {
                soundEngine.tick();
                setInspecting(key);
              }}
              className={`relative cursor-pointer overflow-hidden rounded-2xl border p-6 transition-all ${
                isWinner
                  ? "border-emerald/45 bg-[#0B0F10] shadow-[0_0_50px_rgba(0,229,153,0.1)]"
                  : "border-white/10 bg-[#0B0C10]"
              } ${active ? "ring-1 ring-white/30" : "opacity-85 hover:opacity-100"}`}
            >
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-white/50">
                  {label}
                </span>
                {isWinner && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald/40 bg-emerald/15 px-3 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald">
                    <Crown className="h-3 w-3" />
                    WINNER +{battle.scoreDelta} PTS
                  </span>
                )}
              </div>

              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <ScoreGauge
                  score={report.score}
                  grade={report.grade}
                  size={140}
                />
                <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                  <h3 className="break-all text-base font-bold text-white">
                    {report.target}
                  </h3>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                    <div className="rounded-lg border border-crimson/20 bg-crimson/[0.08] px-2.5 py-1.5 text-crimson">
                      {report.stats.criticalCount} CRIT
                    </div>
                    <div className="rounded-lg border border-amber/20 bg-amber/[0.08] px-2.5 py-1.5 text-amber">
                      {report.stats.highCount} HIGH
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-white/70">
                      {report.stats.filesScanned} FILES
                    </div>
                    <div className="rounded-lg border border-emerald/20 bg-emerald/[0.08] px-2.5 py-1.5 text-emerald">
                      {formatBytes(report.stats.bytesScanned)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-white/[0.07] pt-3 font-mono text-[11px] text-white/45">
                <span>
                  {active ? "Inspecting full breakdown below" : "Click to inspect full report"}
                </span>
                <span className="text-white/75">{report.durationMs}ms</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Detailed Report Switcher */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-white/45">
          <span>Detailed Breakdown:</span>
          <span className="text-white font-bold">
            {inspecting === "A" ? battle.reportA.target : battle.reportB.target}
          </span>
        </div>
        <ReportView
          key={inspecting === "A" ? battle.reportA.id : battle.reportB.id}
          report={inspecting === "A" ? battle.reportA : battle.reportB}
          compactHeader
        />
      </div>
    </motion.div>
  );
}
