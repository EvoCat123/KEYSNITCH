"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Grade } from "@/lib/types";

interface ScoreGaugeProps {
  score: number;
  grade: Grade;
  size?: number;
  baseScore?: number;
}

export function ScoreGauge({
  score,
  grade,
  size = 164,
  baseScore,
}: ScoreGaugeProps) {
  const [displayScore, setDisplayScore] = useState(score);

  useEffect(() => {
    const start = displayScore;
    const diff = score - start;
    if (diff === 0) return;

    const duration = 520;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(start + diff * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score]);

  const strokeWidth = 10;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  const color =
    score >= 85 ? "#00E599" : score >= 60 ? "#FFB020" : "#FF2A4B";
  const glow =
    score >= 85
      ? "rgba(0,229,153,0.35)"
      : score >= 60
        ? "rgba(255,176,32,0.35)"
        : "rgba(255,42,75,0.4)";

  const delta = baseScore !== undefined ? score - baseScore : 0;

  return (
    <div
      className="relative flex flex-col items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ type: "spring", stiffness: 90, damping: 18 }}
          style={{ filter: `drop-shadow(0 0 10px ${glow})` }}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-4xl font-bold tracking-tight text-white">
          {displayScore}
        </span>
        <span
          className="font-mono text-xs font-bold tracking-[0.2em] uppercase mt-0.5"
          style={{ color }}
        >
          GRADE {grade}
        </span>
        {delta > 0 && (
          <span className="mt-1 rounded bg-emerald/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald">
            +{delta} SIM
          </span>
        )}
      </div>
    </div>
  );
}
