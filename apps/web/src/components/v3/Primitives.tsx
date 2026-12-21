"use client";

import React from "react";
import { cx, Icon } from "./Icons";
import type { ToolPayload } from "./types";

export function Toggle({
  on,
  onChange,
  disabled,
}: {
  on?: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!on}
      disabled={disabled}
      onClick={() => onChange && onChange(!on)}
      className={cx(
        "relative w-9 h-5 rounded-full transition-colors flex-none",
        on ? "bg-accent" : "bg-white/10",
        disabled && "opacity-60 cursor-not-allowed"
      )}
    >
      <span
        className={cx(
          "absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform",
          on && "translate-x-4"
        )}
      />
    </button>
  );
}

export function Card({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <div className={cx("rounded-xl border border-line bg-surface", className)}>{children}</div>;
}

export function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-2.5">
      <div className="text-[11px] uppercase tracking-[.08em] text-faint font-medium">{children}</div>
      {right}
    </div>
  );
}

export function ViewHeader({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="h-14 px-6 flex items-center justify-between border-b border-line flex-none">
      <div className="flex items-baseline gap-3 min-w-0">
        <h1 className="text-[15px] font-medium tracking-tight">{title}</h1>
        {sub && <span className="text-[12px] text-faint truncate">{sub}</span>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

export function Btn({
  children,
  onClick,
  primary,
  subtle,
  className = "",
  title,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  primary?: boolean;
  subtle?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cx(
        "h-8 px-3 rounded-lg text-[12.5px] inline-flex items-center gap-1.5 transition-colors",
        primary
          ? "bg-accent text-[#2a1a0c] font-medium hover:brightness-110"
          : subtle
          ? "text-muted hover:text-ink hover:bg-white/5"
          : "bg-surface2 border border-line text-ink hover:bg-white/10",
        className
      )}
    >
      {children}
    </button>
  );
}

export function ToolCard({ tool, onUndo }: { tool: ToolPayload; onUndo: () => void }) {
  const done = tool.progress >= tool.steps.length;
  return (
    <div
      className={cx(
        "rounded-xl border bg-surface overflow-hidden transition-colors",
        done ? "border-line" : "border-[rgba(242,166,90,.35)]"
      )}
    >
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <div className="w-7 h-7 rounded-lg grid place-items-center bg-accentsoft text-accent">
          <Icon n={tool.icon} s={14} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-medium">{tool.undone ? "Reverted · " + tool.title : tool.title}</div>
          <div className="text-[11px] text-faint font-mono truncate">{tool.kind}</div>
        </div>
        {done ? (
          <span className="text-[11px] text-sage inline-flex items-center gap-1">
            <Icon n="check" s={12} />
            {tool.ms}
          </span>
        ) : (
          <span className="text-[11px] text-muted inline-flex items-center gap-1.5">
            <span className="spinner" />
            Running
          </span>
        )}
        {done && tool.undoable && !tool.undone && (
          <button
            type="button"
            onClick={onUndo}
            className="ml-1 h-6 px-2 rounded-md text-[11px] text-muted hover:text-ink hover:bg-white/5 inline-flex items-center gap-1"
          >
            <Icon n="undo" s={11} />
            Undo
          </button>
        )}
      </div>
      <div className="border-t border-line px-3.5 py-2 space-y-1">
        {tool.steps.map((s, i) => (
          <div
            key={i}
            className={cx(
              "flex items-center gap-2.5 text-[12.5px] transition-all",
              i < tool.progress ? "text-muted" : i === tool.progress ? "text-ink" : "text-faint opacity-50",
              tool.undone && "line-through opacity-60"
            )}
          >
            <span className="w-4 grid place-items-center">
              {i < tool.progress ? (
                <Icon n="check" s={12} className="text-sage" sw={2.2} />
              ) : i === tool.progress ? (
                <span className="spinner" />
              ) : (
                <span className="w-1 h-1 rounded-full bg-current" />
              )}
            </span>
            {s}
          </div>
        ))}
      </div>
    </div>
  );
}
