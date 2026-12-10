"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  RotateCcw,
  Shield,
  Sparkles,
  Terminal,
} from "lucide-react";
import { downloadAuditCardPng } from "@/lib/audit-card";
import {
  buildMasterFixPrompt,
  calculateScore,
  formatBytes,
} from "@/lib/scoring";
import { soundEngine } from "@/lib/sound";
import { Finding, ScanReport, Severity } from "@/lib/types";
import { ScoreGauge } from "./ScoreGauge";

interface ReportViewProps {
  report: ScanReport;
  onReset?: () => void;
  compactHeader?: boolean;
}

type FilterKey = "all" | "critical" | "high" | "medium" | "pass";

const SEVERITY_META: Record<
  Severity,
  { label: string; badge: string; border: string; dot: string }
> = {
  critical: {
    label: "CRITICAL",
    badge: "bg-crimson/15 text-crimson border-crimson/35",
    border: "border-crimson/35",
    dot: "bg-crimson",
  },
  high: {
    label: "HIGH",
    badge: "bg-amber/15 text-amber border-amber/35",
    border: "border-amber/30",
    dot: "bg-amber",
  },
  medium: {
    label: "MEDIUM",
    badge: "bg-amber/10 text-amber/90 border-amber/25",
    border: "border-white/15",
    dot: "bg-amber/80",
  },
  low: {
    label: "LOW",
    badge: "bg-white/10 text-white/75 border-white/15",
    border: "border-white/10",
    dot: "bg-white/60",
  },
  pass: {
    label: "PASSED",
    badge: "bg-emerald/15 text-emerald border-emerald/30",
    border: "border-emerald/25",
    dot: "bg-emerald",
  },
};

export function ReportView({
  report,
  onReset,
  compactHeader = false,
}: ReportViewProps) {
  const [filter, setFilter] = useState<FilterKey>("all");
  const [selectedId, setSelectedId] = useState<string>(
    report.findings[0]?.id ?? ""
  );
  const [simulatedFixed, setSimulatedFixed] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showTelemetry, setShowTelemetry] = useState(false);

  const actionableIds = useMemo(
    () => report.findings.filter((f) => f.severity !== "pass").map((f) => f.id),
    [report.findings]
  );

  const { score: effectiveScore, grade: effectiveGrade } = useMemo(
    () => calculateScore(report.findings, simulatedFixed),
    [report.findings, simulatedFixed]
  );

  const filteredFindings = useMemo(() => {
    return report.findings.filter((f) => {
      if (filter === "all") return true;
      if (filter === "medium")
        return f.severity === "medium" || f.severity === "low";
      return f.severity === filter;
    });
  }, [report.findings, filter]);

  const selectedFinding: Finding | undefined =
    report.findings.find((f) => f.id === selectedId) || filteredFindings[0];

  const toggleSimulateFix = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSimulatedFixed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        soundEngine.tick();
      } else {
        next.add(id);
        soundEngine.fixChime();
      }
      return next;
    });
  };

  const handleSimulateAll = () => {
    if (simulatedFixed.size === actionableIds.length) {
      setSimulatedFixed(new Set());
      soundEngine.tick();
    } else {
      setSimulatedFixed(new Set(actionableIds));
      soundEngine.fixChime();
    }
  };

  const copyText = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tag);
      soundEngine.fixChime();
      setTimeout(() => setCopiedId((curr) => (curr === tag ? null : curr)), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadCard = () => {
    soundEngine.sonarPing();
    downloadAuditCardPng(
      report,
      effectiveScore,
      effectiveGrade,
      simulatedFixed.size
    );
  };

  const filterCounts = {
    all: report.findings.length,
    critical: report.stats.criticalCount,
    high: report.stats.highCount,
    medium: report.stats.mediumCount + report.stats.lowCount,
    pass: report.stats.passCount,
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="w-full space-y-6"
    >
      {/* Top Score & Command Summary */}
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B0C10]/95 p-6 shadow-[0_0_90px_rgba(0,0,0,0.65)]">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full blur-3xl transition-colors duration-500"
          style={{
            background:
              effectiveScore >= 85
                ? "rgba(0,229,153,0.12)"
                : effectiveScore >= 60
                  ? "rgba(255,176,32,0.12)"
                  : "rgba(255,42,75,0.14)",
          }}
        />

        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
            <ScoreGauge
              score={effectiveScore}
              grade={effectiveGrade}
              baseScore={report.score}
            />

            <div className="space-y-2.5 max-w-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-white/60">
                  {report.mode === "demo"
                    ? "DEMO AUDIT"
                    : `${report.mode.toUpperCase()} AUDIT`}
                </span>
                <span className="font-mono text-xs text-white/45">
                  {report.stats.filesScanned} assets ·{" "}
                  {formatBytes(report.stats.bytesScanned)} ·{" "}
                  {report.stats.checksRun} checks · {report.durationMs}ms
                </span>
              </div>

              <h2 className="break-all text-xl font-bold tracking-tight text-white sm:text-2xl">
                {report.target}
              </h2>

              <p className="text-sm leading-relaxed text-[#9BA3B4]">
                {simulatedFixed.size > 0
                  ? `Simulating ${simulatedFixed.size} of ${actionableIds.length} fixes — projected score jumped from ${report.score} (${report.grade}) to ${effectiveScore} (${effectiveGrade}).`
                  : report.summary}
              </p>

              {/* Quick Stat Strip */}
              <div className="flex flex-wrap gap-2 pt-1 font-mono text-xs">
                <span className="rounded-md border border-crimson/25 bg-crimson/10 px-2.5 py-1 text-crimson font-semibold">
                  {report.stats.criticalCount} CRITICAL
                </span>
                <span className="rounded-md border border-amber/25 bg-amber/10 px-2.5 py-1 text-amber font-semibold">
                  {report.stats.highCount} HIGH
                </span>
                <span className="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/75">
                  {report.stats.mediumCount + report.stats.lowCount} MED/LOW
                </span>
                <span className="rounded-md border border-emerald/25 bg-emerald/10 px-2.5 py-1 text-emerald font-semibold">
                  {report.stats.passCount} PASSED
                </span>
              </div>
            </div>
          </div>

          {/* Right Action Cluster */}
          <div className="flex flex-wrap gap-2.5 lg:flex-col lg:items-stretch lg:min-w-[235px]">
            <button
              type="button"
              onClick={() =>
                copyText(buildMasterFixPrompt(report, simulatedFixed), "master")
              }
              className="group flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-black transition-all hover:bg-[#E8ECF4] active:scale-[0.98]"
            >
              {copiedId === "master" ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  COPIED MASTER PROMPT
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 text-crimson" />
                  COPY ALL FIX PROMPTS
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadCard}
              className="flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-white transition-all hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98]"
            >
              <Download className="h-3.5 w-3.5 text-white/75" />
              DOWNLOAD PNG CARD
            </button>

            {actionableIds.length > 0 && (
              <button
                type="button"
                onClick={handleSimulateAll}
                className="flex items-center justify-center gap-2 rounded-xl border border-emerald/25 bg-emerald/[0.06] px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald transition-all hover:bg-emerald/15 active:scale-[0.98]"
              >
                <Shield className="h-3.5 w-3.5" />
                {simulatedFixed.size === actionableIds.length
                  ? "RESET SIMULATION"
                  : "SIMULATE ALL FIXES"}
              </button>
            )}

            {!compactHeader && onReset && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.tick();
                  onReset();
                }}
                className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.07] px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-white/55 transition-colors hover:border-white/20 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                NEW SCAN
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0B0C10] p-1">
          {(
            [
              ["all", "ALL"],
              ["critical", "CRITICAL"],
              ["high", "HIGH"],
              ["medium", "MED/LOW"],
              ["pass", "PASSED"],
            ] as Array<[FilterKey, string]>
          ).map(([key, label]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  soundEngine.tick();
                  setFilter(key);
                }}
                className={`relative rounded-lg px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider transition-colors ${
                  active ? "text-white" : "text-white/50 hover:text-white/80"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`filter-pill-${report.id}`}
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-white/10"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  {label}
                  <span className="text-[10px] opacity-65">
                    {filterCounts[key]}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.tick();
            setShowTelemetry((v) => !v);
          }}
          className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider text-white/65 transition-colors hover:border-white/20 hover:text-white"
        >
          <Terminal className="h-3.5 w-3.5 text-crimson" />
          Telemetry Log ({report.telemetry.length})
          {showTelemetry ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Expandable Telemetry Drawer */}
      <AnimatePresence>
        {showTelemetry && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#08090D]"
          >
            <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[280px_1fr]">
              <div className="space-y-2 border-b border-white/[0.07] pb-4 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-4">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">
                  Phase Breakdown
                </div>
                {report.phases.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 font-mono text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white/85">
                        {p.label}
                      </div>
                      <div className="truncate text-[10px] text-white/45">
                        {p.detail}
                      </div>
                    </div>
                    <span className="ml-2 shrink-0 text-[10px] text-white/40">
                      {p.durationMs ?? 0}ms
                    </span>
                  </div>
                ))}
              </div>

              <div className="max-h-56 space-y-1.5 overflow-y-auto font-mono text-xs">
                {report.telemetry.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-start gap-3 rounded px-2 py-1 hover:bg-white/[0.02]"
                  >
                    <span className="shrink-0 text-white/30">{t.timestamp}</span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        t.level === "crit"
                          ? "bg-crimson/20 text-crimson"
                          : t.level === "warn"
                            ? "bg-amber/20 text-amber"
                            : t.level === "pass"
                              ? "bg-emerald/15 text-emerald"
                              : "bg-white/10 text-white/60"
                      }`}
                    >
                      {t.meta || t.level.toUpperCase()}
                    </span>
                    <span className="text-white/80">{t.message}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Split Workbench: Findings List + Sticky X-Ray Evidence Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        {/* Left: Findings Feed */}
        <div className="space-y-2.5">
          {filteredFindings.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[#0B0C10] p-8 text-center font-mono text-xs text-white/45">
              No findings in this severity filter.
            </div>
          ) : (
            filteredFindings.map((finding) => {
              const meta = SEVERITY_META[finding.severity];
              const isSelected = selectedFinding?.id === finding.id;
              const isSimFixed = simulatedFixed.has(finding.id);

              return (
                <motion.div
                  key={finding.id}
                  layout
                  onClick={() => {
                    soundEngine.tick();
                    setSelectedId(finding.id);
                  }}
                  className={`group cursor-pointer rounded-xl border p-4 transition-all ${
                    isSelected
                      ? "border-white/30 bg-[#12141C] shadow-[0_0_30px_rgba(255,255,255,0.04)]"
                      : "border-white/[0.07] bg-[#0B0C10]/90 hover:border-white/20 hover:bg-[#0F1117]"
                  } ${isSimFixed ? "opacity-60" : ""}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider ${
                            isSimFixed
                              ? "border-emerald/35 bg-emerald/15 text-emerald"
                              : meta.badge
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isSimFixed ? "bg-emerald" : meta.dot
                            }`}
                          />
                          {isSimFixed ? "SIMULATED FIX" : meta.label}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-white/40">
                          {finding.category}
                        </span>
                        {finding.pointsDeducted > 0 && !isSimFixed && (
                          <span className="font-mono text-[10px] font-semibold text-crimson/90">
                            -{finding.pointsDeducted} PTS
                          </span>
                        )}
                      </div>

                      <h3
                        className={`text-sm font-semibold text-white sm:text-[15px] ${
                          isSimFixed ? "line-through text-white/50" : ""
                        }`}
                      >
                        {finding.title}
                      </h3>

                      <p className="truncate font-mono text-[11px] text-white/45">
                        {finding.source}
                        {finding.line ? `:${finding.line}` : ""}
                      </p>
                    </div>

                    {finding.severity !== "pass" ? (
                      <button
                        type="button"
                        title="Toggle Simulate Fix"
                        onClick={(e) => toggleSimulateFix(finding.id, e)}
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-all ${
                          isSimFixed
                            ? "border-emerald bg-emerald text-black"
                            : "border-white/15 bg-white/[0.03] text-white/40 hover:border-emerald/60 hover:text-emerald"
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald/80" />
                    )}
                  </div>
                </motion.div>
              );
            })
          )}
        </div>

        {/* Right: Sticky X-Ray Evidence & AI Fix Workbench */}
        {selectedFinding && (
          <div className="lg:sticky lg:top-20 rounded-2xl border border-white/10 bg-[#0B0C10]/95 p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] pb-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">
                  <FileCode2 className="h-3.5 w-3.5 text-crimson" />
                  X-RAY EVIDENCE INSPECTOR
                </div>
                <h3 className="text-lg font-bold text-white">
                  {selectedFinding.title}
                </h3>
              </div>
              {selectedFinding.severity === "critical" ? (
                <AlertOctagon className="h-6 w-6 shrink-0 text-crimson" />
              ) : selectedFinding.severity === "pass" ? (
                <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald" />
              ) : (
                <AlertTriangle className="h-6 w-6 shrink-0 text-amber" />
              )}
            </div>

            {/* Source Location */}
            <div className="rounded-xl border border-white/[0.07] bg-black/45 px-3.5 py-2.5 font-mono text-xs">
              <div className="text-[10px] uppercase tracking-wider text-white/40 mb-1">
                Location
              </div>
              <div className="break-all text-white/90">
                {selectedFinding.source}
                {selectedFinding.line ? (
                  <span className="text-crimson">:{selectedFinding.line}</span>
                ) : null}
              </div>
            </div>

            {/* Redacted Code / Header Proof */}
            {selectedFinding.snippet && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-white/40">
                  <span>Captured Proof (Secrets Redacted)</span>
                  {selectedFinding.maskedSecret && (
                    <span className="rounded bg-crimson/15 px-1.5 py-0.5 text-crimson">
                      {selectedFinding.maskedSecret}
                    </span>
                  )}
                </div>
                <pre className="overflow-x-auto rounded-xl border border-crimson/25 bg-[#060608] p-3.5 font-mono text-xs leading-relaxed text-[#E5E9F0]">
                  <code>{selectedFinding.snippet}</code>
                </pre>
              </div>
            )}

            {/* Plain-English Impact */}
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-white/40">
                {selectedFinding.severity === "pass"
                  ? "Verification"
                  : "Blast Radius — Why This Matters"}
              </div>
              <p className="text-sm leading-relaxed text-[#B2BACB]">
                {selectedFinding.impact}
              </p>
            </div>

            {/* 1-Click Cursor/Claude Fix Prompt */}
            {selectedFinding.severity !== "pass" && (
              <div className="space-y-2.5 rounded-xl border border-emerald/25 bg-emerald/[0.04] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-emerald">
                    <Sparkles className="h-3.5 w-3.5" />
                    1-Click Cursor / Claude Fix Prompt
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(selectedFinding.fixPrompt, selectedFinding.id)
                    }
                    className="flex items-center gap-1.5 rounded-lg bg-emerald px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-black transition-transform hover:brightness-110 active:scale-95"
                  >
                    {copiedId === selectedFinding.id ? (
                      <>
                        <Check className="h-3 w-3" />
                        COPIED
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        COPY FIX
                      </>
                    )}
                  </button>
                </div>
                <p className="font-mono text-xs leading-relaxed text-white/85">
                  {selectedFinding.fixPrompt}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}
