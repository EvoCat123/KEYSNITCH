"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  FolderOpen,
  GitBranch,
  Globe,
  Lock,
  ShieldAlert,
  Swords,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { ReportView } from "@/components/ReportView";
import { ScanTheater } from "@/components/ScanTheater";
import { VsBattleView } from "@/components/VsBattleView";
import { scanBrowserFileList } from "@/lib/folder-scanner";
import { soundEngine } from "@/lib/sound";
import { ScanReport, VsBattleReport } from "@/lib/types";

type AppViewMode = "single" | "vs";
type SingleInputTab = "url" | "github" | "folder";

export default function HomePage() {
  const [appMode, setAppMode] = useState<AppViewMode>("single");
  const [tab, setTab] = useState<SingleInputTab>("url");
  const [inputVal, setInputVal] = useState("");
  const [targetA, setTargetA] = useState("");
  const [targetB, setTargetB] = useState("");

  const [isScanning, setIsScanning] = useState(false);
  const [scanLabel, setScanLabel] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [report, setReport] = useState<ScanReport | null>(null);
  const [battle, setBattle] = useState<VsBattleReport | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const spotlightRef = useRef<HTMLDivElement | null>(null);

  // Mouse-reactive spotlight on pitch-black grid
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!spotlightRef.current) return;
      spotlightRef.current.style.background = `radial-gradient(620px circle at ${e.clientX}px ${e.clientY}px, rgba(255,42,75,0.085), transparent 65%)`;
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    soundEngine.enabled = next;
    setSoundOn(next);
    if (next) soundEngine.tick();
  };

  const resetResults = () => {
    setReport(null);
    setBattle(null);
    setErrorMsg(null);
  };

  const runDemoScan = async () => {
    setErrorMsg(null);
    setReport(null);
    setBattle(null);
    setAppMode("single");
    setTab("url");
    setInputVal("https://vibechat-ai.vercel.app");
    setScanLabel("https://vibechat-ai.vercel.app (DEMO)");
    setIsScanning(true);
    soundEngine.sonarPing();

    try {
      const [res] = await Promise.all([
        fetch("/api/scan/demo"),
        new Promise((r) => setTimeout(r, 1750)),
      ]);
      const data = (await res.json()) as ScanReport;
      setReport(data);
      soundEngine.scanComplete(data.stats.criticalCount > 0);
    } catch {
      setErrorMsg("Could not load demo audit.");
    } finally {
      setIsScanning(false);
    }
  };

  const runSingleScan = async (overrideTab?: SingleInputTab, overrideVal?: string) => {
    const activeTab = overrideTab ?? tab;
    const raw = (overrideVal ?? inputVal).trim();
    if (!raw) {
      setErrorMsg(
        activeTab === "github"
          ? "Enter a public GitHub repo like owner/repo."
          : "Enter a website URL to scan."
      );
      return;
    }

    setErrorMsg(null);
    setReport(null);
    setBattle(null);
    setScanLabel(raw);
    setIsScanning(true);
    soundEngine.sonarPing();

    const minDelay = new Promise((r) => setTimeout(r, 1300));
    try {
      const endpoint =
        activeTab === "github" ? "/api/scan/github" : "/api/scan/url";
      const payload = activeTab === "github" ? { repo: raw } : { url: raw };

      const [res] = await Promise.all([
        fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
        minDelay,
      ]);

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Scan failed.");
      }

      const scanReport = data as ScanReport;
      setReport(scanReport);
      soundEngine.scanComplete(scanReport.stats.criticalCount > 0);
    } catch (err) {
      soundEngine.alertCrit();
      setErrorMsg(err instanceof Error ? err.message : "Scan failed.");
    } finally {
      setIsScanning(false);
    }
  };

  const runVsScan = async (overrideA?: string, overrideB?: string) => {
    const a = (overrideA ?? targetA).trim();
    const b = (overrideB ?? targetB).trim();
    if (!a || !b) {
      setErrorMsg("Enter both Target A and Target B to start a 1v1 showdown.");
      return;
    }

    setErrorMsg(null);
    setReport(null);
    setBattle(null);
    setScanLabel(`${a}  VS  ${b}`);
    setIsScanning(true);
    soundEngine.sonarPing();

    const minDelay = new Promise((r) => setTimeout(r, 1500));
    try {
      const [res] = await Promise.all([
        fetch("/api/scan/vs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetA: a, targetB: b }),
        }),
        minDelay,
      ]);

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "VS scan failed.");
      }

      const vsData = data as VsBattleReport;
      setBattle(vsData);
      soundEngine.scanComplete(
        vsData.reportA.stats.criticalCount > 0 ||
          vsData.reportB.stats.criticalCount > 0
      );
    } catch (err) {
      soundEngine.alertCrit();
      setErrorMsg(err instanceof Error ? err.message : "VS scan failed.");
    } finally {
      setIsScanning(false);
    }
  };

  const handleFolderFiles = useCallback(async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setReport(null);
    setBattle(null);
    setScanLabel(`${files.length} local files (100% private in-browser)`);
    setIsScanning(true);
    soundEngine.sonarPing();

    try {
      const [localReport] = await Promise.all([
        scanBrowserFileList(files),
        new Promise((r) => setTimeout(r, 1100)),
      ]);
      setReport(localReport);
      soundEngine.scanComplete(localReport.stats.criticalCount > 0);
    } catch (err) {
      soundEngine.alertCrit();
      setErrorMsg(
        err instanceof Error ? err.message : "Could not read selected folder."
      );
    } finally {
      setIsScanning(false);
    }
  }, []);

  const hasResult = Boolean(report || battle);

  return (
    <div className="relative min-h-screen bg-[#050507] text-[#F4F6FA]">
      {/* Tactical Grid + Interactive Mouse Spotlight */}
      <div className="pointer-events-none fixed inset-0 ks-grid opacity-90" />
      <div
        ref={spotlightRef}
        className="pointer-events-none fixed inset-0 transition-opacity duration-300"
      />
      <div className="pointer-events-none fixed inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-crimson/50 to-transparent" />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#050507]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => {
              soundEngine.tick();
              resetResults();
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-crimson/40 bg-crimson/10">
              <ShieldAlert className="h-4 w-4 text-crimson" />
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-crimson shadow-[0_0_8px_#FF2A4B]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-base font-bold tracking-[-0.03em] text-white">
                KEYSNITCH
              </span>
              <span className="hidden rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-white/45 sm:inline-block">
                v1.0
              </span>
            </div>
          </button>

          {/* Single Audit vs 1v1 VS Mode Switcher */}
          <div className="flex items-center rounded-xl border border-white/[0.08] bg-[#0B0C10] p-1">
            <button
              type="button"
              onClick={() => {
                soundEngine.tick();
                setAppMode("single");
                resetResults();
              }}
              className={`relative rounded-lg px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider transition-colors ${
                appMode === "single"
                  ? "text-white"
                  : "text-white/45 hover:text-white/80"
              }`}
            >
              {appMode === "single" && (
                <motion.span
                  layoutId="mode-switch"
                  transition={{ type: "spring", stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-white/10"
                />
              )}
              <span className="relative z-10">SINGLE AUDIT</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.tick();
                setAppMode("vs");
                resetResults();
              }}
              className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider transition-colors ${
                appMode === "vs"
                  ? "text-crimson"
                  : "text-white/45 hover:text-white/80"
              }`}
            >
              {appMode === "vs" && (
                <motion.span
                  layoutId="mode-switch"
                  transition={{ type: "spring", stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-lg border border-crimson/35 bg-crimson/15"
                />
              )}
              <Swords className="relative z-10 h-3 w-3" />
              <span className="relative z-10">VS MODE</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              title={soundOn ? "Mute Synth SFX" : "Enable Synth SFX"}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-white/60 transition-colors hover:border-white/20 hover:text-white"
            >
              {soundOn ? (
                <Volume2 className="h-4 w-4 text-emerald" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </button>
            <a
              href="https://github.com/EvoCat123/KEYSNITCH"
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2 font-mono text-xs text-white/70 transition-colors hover:border-white/20 hover:text-white sm:flex"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>REPO</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto flex max-w-6xl flex-col items-center px-4 pb-24 pt-10 sm:px-6 sm:pt-16">
        {/* Hero & Command Deck (collapses cleanly when inspecting results) */}
        {!hasResult && !isScanning && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="w-full max-w-3xl text-center"
          >
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-crimson/30 bg-crimson/[0.08] px-3.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-crimson">
              <Zap className="h-3 w-3" />
              {appMode === "vs"
                ? "1V1 HEAD-TO-HEAD SECURITY SHOWDOWN"
                : "PRE-FLIGHT LEAK SCANNER FOR VIBE CODERS"}
            </div>

            <h1 className="text-4xl font-bold leading-[1.03] tracking-[-0.04em] text-white sm:text-6xl">
              {appMode === "vs" ? (
                <>
                  WHO SHIPPED THE{" "}
                  <span className="text-crimson">CLEANER</span> APP?
                </>
              ) : (
                <>
                  DON&apos;T SHIP{" "}
                  <span className="text-crimson">LEAKED KEYS.</span>
                </>
              )}
            </h1>

            <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#9BA3B4] sm:text-base">
              {appMode === "vs"
                ? "Drop any two live URLs or public GitHub repos to run a parallel security audit and crown the winner in 3 seconds."
                : "Paste a live URL, public GitHub repo, or drop a local folder. Catch exposed OpenAI, Stripe & Supabase keys, open .env files, public source maps, and AI-coded security holes—with 1-click Cursor & Claude fix prompts."}
            </p>

            {/* Command Deck Card */}
            <div className="mt-9 rounded-2xl border border-white/12 bg-[#0B0C10]/95 p-3 shadow-[0_24px_80px_rgba(0,0,0,0.75)] backdrop-blur-xl sm:p-4">
              {appMode === "single" ? (
                <>
                  {/* Mode Tabs */}
                  <div className="mb-3 flex items-center gap-1.5 border-b border-white/[0.07] pb-3">
                    {(
                      [
                        { id: "url", label: "Live URL", icon: Globe },
                        { id: "github", label: "GitHub Repo", icon: GitBranch },
                        { id: "folder", label: "Local Folder", icon: FolderOpen },
                      ] as Array<{
                        id: SingleInputTab;
                        label: string;
                        icon: typeof Globe;
                      }>
                    ).map(({ id, label, icon: Icon }) => {
                      const active = tab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            soundEngine.tick();
                            setTab(id);
                            setErrorMsg(null);
                          }}
                          className={`relative flex items-center gap-2 rounded-lg px-3.5 py-2 font-mono text-xs font-semibold transition-colors ${
                            active
                              ? "text-white"
                              : "text-white/45 hover:text-white/80"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="input-tab"
                              transition={{
                                type: "spring",
                                stiffness: 420,
                                damping: 32,
                              }}
                              className="absolute inset-0 rounded-lg border border-white/15 bg-white/[0.08]"
                            />
                          )}
                          <Icon className="relative z-10 h-3.5 w-3.5" />
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {tab === "folder" ? (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragging(false);
                        if (e.dataTransfer.files?.length) {
                          handleFolderFiles(e.dataTransfer.files);
                        }
                      }}
                      onClick={() => folderInputRef.current?.click()}
                      className={`cursor-pointer rounded-xl border border-dashed p-8 transition-all ${
                        isDragging
                          ? "border-crimson bg-crimson/10"
                          : "border-white/15 bg-black/40 hover:border-white/30 hover:bg-black/60"
                      }`}
                    >
                      <input
                        ref={folderInputRef}
                        type="file"
                        multiple
                        webkitdirectory=""
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) handleFolderFiles(e.target.files);
                        }}
                      />
                      <FolderOpen className="mx-auto h-8 w-8 text-crimson" />
                      <div className="mt-3 text-sm font-semibold text-white">
                        Click to select a project folder or drop files here
                      </div>
                      <div className="mt-1 flex items-center justify-center gap-1.5 font-mono text-xs text-emerald">
                        <Lock className="h-3 w-3" />
                        100% private — scans locally in your browser, zero uploads
                      </div>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        runSingleScan();
                      }}
                      className="flex flex-col gap-2.5 sm:flex-row"
                    >
                      <input
                        type="text"
                        value={inputVal}
                        onChange={(e) => setInputVal(e.target.value)}
                        placeholder={
                          tab === "github"
                            ? "github.com/owner/repo  or  owner/repo"
                            : "https://your-vibe-coded-app.vercel.app"
                        }
                        className="w-full flex-1 rounded-xl border border-white/10 bg-black/60 px-4 py-3.5 font-mono text-sm text-white placeholder-white/30 outline-none transition-colors focus:border-crimson/70"
                      />
                      <button
                        type="submit"
                        className="group flex items-center justify-center gap-2 rounded-xl bg-crimson px-6 py-3.5 font-mono text-xs font-bold uppercase tracking-[0.16em] text-white shadow-[0_0_30px_rgba(255,42,75,0.35)] transition-all hover:brightness-110 active:scale-[0.98]"
                      >
                        SCAN NOW
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                      </button>
                    </form>
                  )}
                </>
              ) : (
                /* VS Mode Dual Inputs */
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runVsScan();
                  }}
                  className="space-y-3"
                >
                  <div className="grid grid-cols-1 items-center gap-2.5 sm:grid-cols-[1fr_auto_1fr]">
                    <input
                      type="text"
                      value={targetA}
                      onChange={(e) => setTargetA(e.target.value)}
                      placeholder="Target A (URL or owner/repo)"
                      className="w-full rounded-xl border border-white/10 bg-black/60 px-4 py-3.5 font-mono text-xs text-white placeholder-white/30 outline-none focus:border-crimson/70"
                    />
                    <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full border border-crimson/40 bg-crimson/15 font-mono text-[11px] font-bold text-crimson">
                      VS
                    </div>
                    <input
                      type="text"
                      value={targetB}
                      onChange={(e) => setTargetB(e.target.value)}
                      placeholder="Target B (URL or owner/repo)"
                      className="w-full rounded-xl border border-white/10 bg-black/60 px-4 py-3.5 font-mono text-xs text-white placeholder-white/30 outline-none focus:border-crimson/70"
                    />
                  </div>
                  <button
                    type="submit"
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-crimson px-6 py-3.5 font-mono text-xs font-bold uppercase tracking-[0.18em] text-white shadow-[0_0_30px_rgba(255,42,75,0.35)] transition-all hover:brightness-110 active:scale-[0.98]"
                  >
                    <Swords className="h-4 w-4" />
                    LAUNCH 1V1 SECURITY SHOWDOWN
                  </button>
                </form>
              )}
            </div>

            {/* Error Alert */}
            {errorMsg && (
              <div className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-crimson/35 bg-crimson/10 px-4 py-2.5 font-mono text-xs text-crimson">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 1-Click Quick-Test Pills */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-white/35">
                Quick test:
              </span>
              {appMode === "single" ? (
                <>
                  <button
                    type="button"
                    onClick={runDemoScan}
                    className="rounded-full border border-crimson/35 bg-crimson/10 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-crimson transition-all hover:bg-crimson/20"
                  >
                    ⚡ Vulnerable Vibe-Coded Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("url");
                      setInputVal("https://vercel.com");
                      runSingleScan("url", "https://vercel.com");
                    }}
                    className="rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 font-mono text-[11px] text-white/70 transition-all hover:border-white/25 hover:text-white"
                  >
                    vercel.com
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("github");
                      setInputVal("notnotnotnoone/agora");
                      runSingleScan("github", "notnotnotnoone/agora");
                    }}
                    className="rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 font-mono text-[11px] text-white/70 transition-all hover:border-white/25 hover:text-white"
                  >
                    github: notnotnotnoone/agora
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTargetA("https://vercel.com");
                    setTargetB("https://notnotnotnoone.github.io");
                    runVsScan(
                      "https://vercel.com",
                      "https://notnotnotnoone.github.io"
                    );
                  }}
                  className="rounded-full border border-crimson/35 bg-crimson/10 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-crimson transition-all hover:bg-crimson/20"
                >
                  ⚡ vercel.com vs notnotnotnoone.github.io
                </button>
              )}
            </div>

            {/* Capabilities Strip */}
            <div className="mt-14 grid grid-cols-2 gap-3 text-left sm:grid-cols-4">
              {[
                {
                  k: "18+ PROVIDERS",
                  v: "OpenAI, Anthropic, Stripe, AWS, Groq, Resend, DB URLs",
                },
                {
                  k: "JWT DECODER",
                  v: "Catches Supabase service_role without false-flagging anon keys",
                },
                {
                  k: "EXPOSURE PROBE",
                  v: "Detects open /.env, /.git/config & public .js.map source maps",
                },
                {
                  k: "FIX PROMPTS",
                  v: "1-click Cursor & Claude prompts + live score fix simulator",
                },
              ].map((item) => (
                <div
                  key={item.k}
                  className="rounded-xl border border-white/[0.07] bg-[#0B0C10]/75 p-3.5"
                >
                  <div className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-crimson">
                    {item.k}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-white/60">
                    {item.v}
                  </p>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {/* Active Live Scan Theater */}
        <AnimatePresence mode="wait">
          {isScanning && (
            <ScanTheater
              key="theater"
              targetLabel={scanLabel}
              modeLabel={tab.toUpperCase()}
              isVsMode={appMode === "vs"}
            />
          )}
        </AnimatePresence>

        {/* Single Audit Result */}
        {!isScanning && report && (
          <ReportView report={report} onReset={resetResults} />
        )}

        {/* VS Mode Result */}
        {!isScanning && battle && (
          <VsBattleView battle={battle} onReset={resetResults} />
        )}
      </main>
    </div>
  );
}
