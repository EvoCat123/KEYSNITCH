export type Severity = "critical" | "high" | "medium" | "low" | "pass";

export type FindingCategory =
  | "secret"
  | "exposure"
  | "headers"
  | "code"
  | "hygiene";

export type ScanMode = "url" | "github" | "folder" | "demo";

export type Grade = "A+" | "A" | "B" | "C" | "D" | "F";

export interface Finding {
  id: string;
  title: string;
  severity: Severity;
  category: FindingCategory;
  source: string;
  line?: number;
  snippet?: string;
  maskedSecret?: string;
  impact: string;
  fixPrompt: string;
  pointsDeducted: number;
}

export interface TelemetryEvent {
  id: string;
  timestamp: string;
  level: "info" | "warn" | "crit" | "pass";
  message: string;
  meta?: string;
}

export interface ScanPhase {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "warn" | "crit";
  detail?: string;
  durationMs?: number;
}

export interface ScanStats {
  filesScanned: number;
  bytesScanned: number;
  checksRun: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  passCount: number;
}

export interface ScanReport {
  id: string;
  target: string;
  mode: ScanMode;
  score: number;
  grade: Grade;
  scannedAt: string;
  durationMs: number;
  stats: ScanStats;
  findings: Finding[];
  telemetry: TelemetryEvent[];
  phases: ScanPhase[];
  summary: string;
}

export interface VsBattleReport {
  id: string;
  scannedAt: string;
  durationMs: number;
  winner: "A" | "B" | "tie";
  scoreDelta: number;
  verdict: string;
  reportA: ScanReport;
  reportB: ScanReport;
}

export interface FolderFileInput {
  path: string;
  content: string;
  size?: number;
}
