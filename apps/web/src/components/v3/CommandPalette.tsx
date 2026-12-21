"use client";

import React, { useEffect, useMemo, useState } from "react";
import { cx, Icon, Kbd } from "./Icons";
import { ACTIONS, EXTRA_ACTIONS, NAV, ViewId } from "./types";

function fuzzy(q: string, s: string) {
  const qq = q.toLowerCase();
  const ss = s.toLowerCase();
  let i = 0;
  for (const c of ss) {
    if (c === qq[i]) i++;
  }
  return i === qq.length;
}

export function CommandPalette({
  onClose,
  onRun,
  onNav,
}: {
  onClose: () => void;
  onRun: (prompt: string) => void;
  onNav: (view: ViewId) => void;
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);

  const items = useMemo(() => {
    const all: { group: string; label: string; icon: string; hint?: string; run: () => void }[] = [
      ...[...ACTIONS, ...EXTRA_ACTIONS].map((a) => ({
        group: "Actions",
        label: a.label,
        icon: a.icon,
        hint: "hint" in a && typeof a.hint === "string" ? a.hint : undefined,
        run: () => onRun(a.prompt),
      })),
      ...NAV.map((n) => ({
        group: "Go to",
        label: n.label,
        icon: n.icon,
        hint: n.key,
        run: () => onNav(n.id),
      })),
    ];
    const f = q ? all.filter((i) => fuzzy(q, i.label)) : all;
    if (q) {
      f.push({
        group: "Ask OVI",
        label: `Ask “${q}”`,
        icon: "sparkle",
        hint: "Enter",
        run: () => onRun(q),
      });
    }
    return f;
  }, [q, onRun, onNav]);

  useEffect(() => {
    setSel(0);
  }, [q]);

  const go = (i: number) => {
    const it = items[i];
    if (it) {
      onClose();
      it.run();
    }
  };

  let lastGroup: string | null = null;

  return (
    <div className="absolute inset-0 z-40 bg-black/35 backdrop-blur-[2px] fade" onMouseDown={onClose}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="pop absolute left-0 right-0 mx-auto top-[88px] w-[580px] rounded-2xl border border-white/10 bg-[rgba(30,28,32,.94)] backdrop-blur-xl shadow-[0_30px_80px_rgba(0,0,0,.6)] overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 h-14 border-b border-line">
          <Icon n="command" s={16} className="text-accent" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Run an action, jump somewhere, or ask anything…"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(items.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") {
                go(sel);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            className="flex-1 bg-transparent outline-none focus-visible:outline-none text-[15px] placeholder:text-faint"
          />
          <kbd>Esc</kbd>
        </div>

        <div className="scroll max-h-[380px] overflow-y-auto p-2">
          {items.map((it, i) => {
            const head = it.group !== lastGroup;
            lastGroup = it.group;
            return (
              <React.Fragment key={it.group + it.label}>
                {head && (
                  <div className="px-2.5 pt-2 pb-1 text-[11px] text-faint uppercase tracking-[.08em]">
                    {it.group}
                  </div>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setSel(i)}
                  onClick={() => go(i)}
                  className={cx(
                    "w-full flex items-center gap-3 px-2.5 h-10 rounded-lg text-left text-[13.5px]",
                    sel === i ? "bg-white/[.07] text-ink" : "text-muted"
                  )}
                >
                  <Icon n={it.icon} s={15} className={sel === i ? "text-accent" : "text-faint"} />
                  <span className="flex-1">{it.label}</span>
                  {it.hint && <Kbd k={it.hint} />}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
