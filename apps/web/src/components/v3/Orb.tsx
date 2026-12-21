"use client";

import React, { useEffect, useRef, useState } from "react";
import { cx } from "./Icons";
import type { VoiceState } from "./types";

export const ORB_STATES: Record<
  VoiceState,
  { c1: string; c2: string; speed: string; anim: string; label: string }
> = {
  idle:      { c1: "#DCD3C8", c2: "#6B635A", speed: "9s",   anim: "breathe 5s ease-in-out infinite",  label: "Waiting for “Hey OVI”" },
  listening: { c1: "#F7B26B", c2: "#C4552E", speed: "3.2s", anim: "breathe 1.3s ease-in-out infinite", label: "Listening…" },
  thinking:  { c1: "#C2B5F7", c2: "#5A4BB3", speed: "1.6s", anim: "breathe 2.2s ease-in-out infinite", label: "Thinking…" },
  speaking:  { c1: "#F8CD8F", c2: "#D76A57", speed: "2.4s", anim: "talk .9s ease-in-out infinite",     label: "Speaking…" },
};

export function Orb({
  state = "idle",
  size = 40,
  onClick,
  title,
}: {
  state?: VoiceState;
  size?: number;
  onClick?: () => void;
  title?: string;
}) {
  const o = ORB_STATES[state];
  const style = {
    width: size,
    height: size,
    "--c1": o.c1,
    "--c2": o.c2,
    "--speed": o.speed,
  } as React.CSSProperties;

  const inner = (
    <>
      <span className="orb-glow" />
      {state === "listening" && (
        <>
          <span className="orb-ring" />
          <span className="orb-ring" style={{ animationDelay: ".75s" }} />
        </>
      )}
      <span className="orb-body" style={{ animation: o.anim }}>
        <span className="orb-core" />
        <span className="orb-swirl" />
        <span className="orb-sheen" />
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={title || o.label}
        className={cx("orb-wrap cursor-pointer")}
        style={style}
      >
        {inner}
      </button>
    );
  }

  return (
    <span title={title} aria-label={title || o.label} className="orb-wrap" style={style}>
      {inner}
    </span>
  );
}

export function Wave({ state, bars = 40, h = 28 }: { state: VoiceState; bars?: number; h?: number }) {
  const [v, setV] = useState<number[]>(() => Array(bars).fill(0.1));
  const t = useRef(0);

  useEffect(() => {
    const id = setInterval(() => {
      t.current += 1;
      const T = t.current;
      setV((prev) =>
        prev.map((p, i) => {
          const x = i / (bars - 1);
          const env = Math.pow(Math.sin(Math.PI * x), 0.55);
          let target: number;
          if (state === "idle") target = 0.07 + 0.04 * Math.sin(T * 0.15 + i * 0.5);
          else if (state === "listening") target = (0.15 + Math.random() * 0.85) * env;
          else if (state === "thinking") target = 0.1 + 0.32 * (0.5 + 0.5 * Math.sin(T * 0.35 - i * 0.42));
          else target = (0.2 + Math.random() * 0.8) * (0.35 + 0.65 * Math.abs(Math.sin(T * 0.17))) * env;
          return p + (target - p) * 0.45;
        })
      );
    }, 60);
    return () => clearInterval(id);
  }, [state, bars]);

  const c = ORB_STATES[state].c1;
  return (
    <div className="flex items-center gap-[3px]" style={{ height: h }}>
      {v.map((x, i) => (
        <span
          key={i}
          className="w-[3px] rounded-full"
          style={{ height: Math.max(2, x * h), background: c, opacity: 0.45 + x * 0.55 }}
        />
      ))}
    </div>
  );
}
