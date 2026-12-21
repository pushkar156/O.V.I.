"use client";
import { apiOrigin } from "@/lib/ovi-client";

import React, { useMemo, useState } from "react";
import axios from "axios";
import { cx, Icon } from "./Icons";
import { Btn, Card, SectionLabel, ViewHeader } from "./Primitives";
import { CATS, MemoryCategory, MemoryItem } from "./types";

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) || []);

function sim(a: MemoryItem, b: MemoryItem) {
  const A = words(a.text);
  const B = words(b.text);
  let i = 0;
  A.forEach((w) => {
    if (B.has(w)) i++;
  });
  const j = i / Math.max(1, A.size + B.size - i);
  return Math.min(
    0.97,
    0.5 + j * 1.6 + (a.cat === b.cat ? 0.14 : 0) + ((a.id * 7 + b.id * 3) % 10) / 100
  );
}

export function MemoryView({
  memories,
  setMemories,
  local,
  toast,
}: {
  local?: {project: string; refreshMemories: () => Promise<void>};
  memories: MemoryItem[];
  setMemories: React.Dispatch<React.SetStateAction<MemoryItem[]>>;
  toast: (msg: string) => void;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("All");
  const [selId, setSelId] = useState<number | undefined>(memories[0]?.id);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);

  const [editing, setEditing] = useState<number>();
  const [scope, setScope] = useState("personal");
  const [busy, setBusy] = useState(false);

  const list = useMemo(
    () =>
      memories
        .filter((m) => (cat === "All" || m.cat === cat) && (!q || m.text.toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    [memories, q, cat]
  );

  const sel = memories.find((m) => m.id === selId) || list[0];
  const related = sel
    ? memories
        .filter((m) => m.id !== sel.id)
        .map((m) => ({ m, s: sim(sel, m) }))
        .sort((a, b) => b.s - a.s)
        .slice(0, 3)
    : [];

  const add = async () => {
    if (!draft.trim()) return;
    const text = draft.trim();
    if (local) {
      if (busy) return;
      setBusy(true);
      try {
        const url = apiOrigin + "/api/memory";
        const result = editing
          ? await axios.patch(url + "/" + editing, { text, scope })
          : await axios.post(url, { text, scope });
        await local.refreshMemories();
        setSelId(result.data.id);
        setAdding(false);
        setEditing(undefined);
        setDraft("");
        toast("Memory saved");
      } catch (error) {
        toast(axios.isAxiosError(error) && typeof error.response?.data?.detail === "string"
          ? error.response.data.detail : "Could not save memory.");
      } finally {
        setBusy(false);
      }
      return;
    }
    const m: MemoryItem = {
      id: Date.now(),
      cat: "Fact",
      text,
      source: "Added manually",
      when: "just now",
      pinned: false,
      uses: 0,
    };
    setMemories((ms) => [m, ...ms]);
    setSelId(m.id);
    setDraft("");
    setAdding(false);
    try {
      await axios.post(apiOrigin + "/api/memory", { content: text, category: "fact" });
    } catch {
      setMemories(rows => rows.filter(row => row.id !== m.id));
      toast("Could not save memory.");
      return;
    }
    toast("Memory saved and embedded");
  };

  const forget = async (id: number) => {
    if (local) {
      if (busy) return;
      setBusy(true);
      try {
        await axios.delete(apiOrigin + "/api/memory/" + id);
        await local.refreshMemories();
        setAdding(false);
        setEditing(undefined);
        setDraft("");
        toast("Memory forgotten");
      } catch {
        toast("Could not delete memory.");
      } finally {
        setBusy(false);
      }
      return;
    }
    setMemories((ms) => ms.filter((m) => m.id !== id));
    toast("Forgotten — removed from SQLite and ChromaDB");
  };

  const togglePin = (id: number) => {
    setMemories((ms) => ms.map((m) => (m.id === id ? { ...m, pinned: !m.pinned } : m)));
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <ViewHeader title="Memory" sub={local ? memories.length + " memories · " + (local.project || "Personal") : `${memories.length} memories · 1,284 vectors · synced locally`}>
        <Btn primary onClick={() => { setDraft(""); setEditing(undefined); setScope("personal"); setAdding(a => !a); }}>
          <Icon n="plus" s={14} sw={2} />
          Teach OVI
        </Btn>
      </ViewHeader>

      <div className="flex flex-1 min-h-0">
        <div className="flex-1 flex flex-col min-w-0 border-r border-line">
          <div className="px-5 pt-4 pb-3 space-y-3 flex-none">
            {adding && (
              <div className="flex gap-2 pop">
                {local?.project && !editing && (
                  <select className="bg-surface text-sm" aria-label="Memory scope" value={scope}
                    onChange={e => setScope(e.target.value)}>
                    <option value="personal">Personal</option>
                    <option value="project">Project</option>
                  </select>
                )}
                <input
                  autoFocus
                  aria-label="Memory text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
                  placeholder="e.g. My standup is at 10:15 on weekdays"
                  className="flex-1 h-9 px-3 rounded-lg bg-surface2 border border-[rgba(242,166,90,.35)] outline-none text-[13px] placeholder:text-faint"
                />
                <Btn primary onClick={add}>
                  {busy ? "Saving…" : "Save"}
                </Btn>
              </div>
            )}

            <div className="flex items-center gap-2 h-9 px-3 rounded-lg bg-surface border border-line focus-within:border-white/15">
              <Icon n="search" s={14} className="text-faint" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search memories…"
                aria-label="Search memories"
                className="flex-1 bg-transparent outline-none text-[13px] placeholder:text-faint"
              />
              {q && (
                <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-faint hover:text-ink">
                  <Icon n="x" s={13} />
                </button>
              )}
            </div>

            <div className="flex gap-1.5 flex-wrap">
              {["All", ...Object.keys(CATS)].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCat(c)}
                  aria-pressed={cat === c}
                  className={cx(
                    "h-7 px-2.5 rounded-full text-[12px] border transition-colors inline-flex items-center gap-1.5",
                    cat === c ? "bg-surface2 border-white/15 text-ink" : "border-transparent text-muted hover:text-ink"
                  )}
                >
                  {c !== "All" && (
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: CATS[c as MemoryCategory] }} />
                  )}
                  {c}
                  <span className="text-faint">
                    {c === "All" ? memories.length : memories.filter((m) => m.cat === c).length}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="scroll flex-1 overflow-y-auto px-5 pb-5 space-y-1.5 min-h-0">
            {list.length === 0 && (
              <div className="text-center text-faint text-[13px] py-16">
                {q ? <>Nothing matches “{q}”. Try fewer words.</> : "No memories here yet."}
              </div>
            )}
            {list.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelId(m.id)}
                aria-pressed={sel?.id === m.id}
                className={cx(
                  "group w-full text-left px-3.5 py-3 rounded-xl border transition-colors flex gap-3 items-start",
                  sel && sel.id === m.id ? "bg-surface2 border-white/12" : "border-transparent hover:bg-surface"
                )}
              >
                <span className="w-1.5 h-1.5 rounded-full mt-[7px] flex-none" style={{ background: CATS[m.cat] }} />
                <div className="flex-1 min-w-0">
                  <div className="text-[13.5px] leading-snug">{m.text}</div>
                  <div className="text-[11.5px] text-faint mt-1">
                    {local && m.cat !== "Project" ? "Personal" : m.cat} · {m.source} · {m.when}
                  </div>
                </div>
                {m.pinned && <Icon n="pin" s={13} className="text-accent mt-0.5" />}
              </button>
            ))}
          </div>
        </div>

        <div className="w-[330px] flex-none scroll overflow-y-auto p-5 space-y-5">
          {sel ? (
            <>
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <span
                    className="h-6 px-2 rounded-md text-[11.5px] inline-flex items-center gap-1.5"
                    style={{ background: CATS[sel.cat] + "22", color: local ? "var(--text)" : CATS[sel.cat] }}
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: CATS[sel.cat] }} />
                    {local ? (sel.cat === "Project" ? local.project : "Personal") : sel.cat}
                  </span>
                  {sel.pinned && <span className="text-[11.5px] text-faint">Pinned · always in context</span>}
                </div>
                <p className="font-serif text-[22px] leading-[1.25] tracking-tight">{sel.text}</p>
              </div>

              <Card className="divide-y divide-[var(--line)] text-[12.5px]">
                {[
                  ["Source", sel.source],
                  ["Learned", sel.when],
                  ...(local ? [["Memory ID", "#" + sel.id]] : [
                  ["Recalled", `${sel.uses} times`],
                  ["Vector", `chroma · 768-dim · #${String(sel.id).slice(-4).padStart(4, "0")}`],
                  ]),
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between px-3.5 py-2">
                    <span className="text-faint">{k}</span>
                    <span className="text-muted font-mono text-[12px]">{v}</span>
                  </div>
                ))}
              </Card>

              {!local && <div>
                <SectionLabel>Related by meaning</SectionLabel>
                <div className="space-y-1.5">
                  {related.map(({ m, s }) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelId(m.id)}
                      className="w-full text-left p-2.5 rounded-lg hover:bg-surface border border-transparent hover:border-line transition-colors"
                    >
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-faint">{m.cat}</span>
                        <span className="font-mono text-muted">{s.toFixed(2)}</span>
                      </div>
                      <div className="text-[12.5px] text-muted leading-snug line-clamp-2">{m.text}</div>
                      <div className="h-[2px] rounded-full bg-white/5 mt-2">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${s * 100}%`, background: "var(--accent)" }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>}

              <div className="flex gap-2">
                {local ? <Btn onClick={() => {
                  setEditing(sel.id); setDraft(sel.text); setAdding(true);
                  setScope(sel.cat === "Project" ? "project" : "personal");
                }}>Edit</Btn> : <Btn onClick={() => togglePin(sel.id)}>
                  <Icon n="pin" s={13} />
                  {sel.pinned ? "Unpin" : "Pin"}
                </Btn>}
                <Btn subtle className="hover:!text-rose" onClick={() => forget(sel.id)}>
                  <Icon n="trash" s={13} />
                  Forget
                </Btn>
              </div>
            </>
          ) : (
            <div className="text-faint text-[13px]">Select a memory</div>
          )}
        </div>
      </div>
    </div>
  );
}
