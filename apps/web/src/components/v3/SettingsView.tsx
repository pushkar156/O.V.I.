"use client";

import React, { useState } from "react";
import { cx, Icon, Kbd } from "./Icons";
import { Btn, Card, SectionLabel, Toggle, ViewHeader } from "./Primitives";
import { INITIAL_ROUTINES, RoutineItem } from "./types";

function Row({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-6 px-4 py-3.5">
      <div className="flex-1 min-w-0">
        <div className="text-[13.5px]">{title}</div>
        {desc && <div className="text-[12px] text-faint mt-0.5">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

function Segmented({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="inline-flex p-0.5 rounded-lg bg-black/25 border border-line">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={cx(
            "h-7 px-2.5 rounded-md text-[12px] font-mono transition-colors",
            value === o ? "bg-surface2 text-ink shadow" : "text-faint hover:text-muted"
          )}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function SettingsView({
  onRun,
  toast,
  previewVoice,
}: {
  onRun: (prompt: string) => void;
  toast: (msg: string) => void;
  previewVoice: (voiceName: string) => void;
}) {
  const [tab, setTab] = useState("Routines");
  const [routines, setRoutines] = useState<RoutineItem[]>(INITIAL_ROUTINES);
  const [openId, setOpenId] = useState<string | null>("coding");
  const [model, setModel] = useState("qwen2.5:7b");
  const [sens, setSens] = useState(60);
  const [stt, setStt] = useState("small.en");
  const [tts, setTts] = useState("Sonia");
  const [prefs, setPrefs] = useState({
    ptt: false,
    speak: true,
    confirm: true,
    vision: true,
    mesh: true,
    learn: true,
  });
  const [wipe, setWipe] = useState(false);

  const setP = (k: keyof typeof prefs) => (v: boolean) => setPrefs((p) => ({ ...p, [k]: v }));
  const tabs = ["Routines", "Voice & Model", "Privacy", "Shortcuts"];

  return (
    <div className="flex flex-col h-full min-h-0">
      <ViewHeader title="Routines & Settings">
        <div className="inline-flex p-0.5 rounded-lg bg-black/25 border border-line">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cx(
                "h-7 px-3 rounded-md text-[12.5px] transition-colors",
                tab === t ? "bg-surface2 text-ink" : "text-muted hover:text-ink"
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </ViewHeader>

      <div className="scroll flex-1 overflow-y-auto min-h-0">
        <div className="max-w-[760px] mx-auto p-6 space-y-6">
          {tab === "Routines" && (
            <div className="space-y-2.5 fade">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[13px] text-muted">
                  Routines bundle OS actions behind one phrase, hotkey or schedule.
                </p>
                <Btn onClick={() => toast("Routine builder: describe it in plain words and OVI drafts the steps")}>
                  <Icon n="plus" s={14} />
                  New routine
                </Btn>
              </div>

              {routines.map((r) => {
                const open = openId === r.id;
                return (
                  <Card key={r.id} className={cx("transition-colors", open && "bg-surface2 border-white/12")}>
                    <div
                      className="flex items-center gap-3 px-4 py-3 cursor-pointer"
                      onClick={() => setOpenId(open ? null : r.id)}
                    >
                      <div
                        className={cx(
                          "w-9 h-9 rounded-lg grid place-items-center",
                          r.on ? "bg-accentsoft text-accent" : "bg-white/5 text-faint"
                        )}
                      >
                        <Icon n={r.icon} s={16} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-medium">{r.name}</div>
                        <div className="flex gap-1.5 mt-1">
                          {r.triggers.map((t) => (
                            <span
                              key={t}
                              className="text-[11px] px-1.5 h-5 inline-flex items-center rounded bg-black/25 border border-line text-muted font-mono"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                      <span className="text-[11.5px] text-faint">{r.steps.length} steps</span>
                      <div onClick={(e) => e.stopPropagation()}>
                        <Toggle
                          on={r.on}
                          onChange={(v) => setRoutines((rs) => rs.map((x) => (x.id === r.id ? { ...x, on: v } : x)))}
                        />
                      </div>
                      <Icon n="chev" s={14} className={cx("text-faint transition-transform", open && "rotate-90")} />
                    </div>

                    {open && (
                      <div className="px-4 pb-4 pop">
                        <div className="ml-[18px] border-l border-line pl-6 space-y-2.5 py-1">
                          {r.steps.map((s, i) => (
                            <div key={i} className="relative text-[13px] text-muted">
                              <span className="absolute -left-[31px] top-[1px] w-[13px] h-[13px] rounded-full bg-[#1f1c20] border border-white/15 grid place-items-center text-[8px] text-faint font-mono">
                                {i + 1}
                              </span>
                              {s}
                            </div>
                          ))}
                        </div>
                        <div className="flex gap-2 mt-4 ml-[42px]">
                          <Btn primary onClick={() => onRun(r.prompt)}>
                            <Icon n="play" s={12} />
                            Run now
                          </Btn>
                          <Btn subtle onClick={() => toast("Edit routines in config/routines.yaml")}>
                            Edit steps
                          </Btn>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}

          {tab === "Voice & Model" && (
            <div className="space-y-6 fade">
              <div>
                <SectionLabel>Language model · Ollama</SectionLabel>
                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    ["qwen2.5:7b", "4.7 GB", "Balanced, default"],
                    ["llama3.1:8b", "4.9 GB", "General reasoning"],
                    ["moondream", "1.7 GB", "Screen vision"],
                  ].map(([n, s, d]) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setModel(n);
                        toast(`Selected ${n} on Ollama`);
                      }}
                      className={cx(
                        "text-left p-3.5 rounded-xl border transition-colors",
                        model === n
                          ? "border-[rgba(242,166,90,.5)] bg-accentsoft"
                          : "border-line bg-surface hover:bg-surface2"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[12.5px]">{n}</span>
                        {model === n && <Icon n="check" s={13} className="text-accent" sw={2.2} />}
                      </div>
                      <div className="text-[11.5px] text-faint mt-1.5">
                        {d} · {s}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <SectionLabel>Listening</SectionLabel>
                <Card className="divide-y divide-[var(--line)]">
                  <Row title="Wake word" desc="Detected on-device; audio never leaves the PC">
                    <span className="font-serif italic text-[17px]">“Hey OVI”</span>
                  </Row>
                  <Row
                    title="Sensitivity"
                    desc={
                      sens > 75
                        ? "Responsive — may trigger on similar words"
                        : sens < 40
                        ? "Strict — speak clearly"
                        : "Balanced"
                    }
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={sens}
                        onChange={(e) => setSens(+e.target.value)}
                        className="w-40"
                      />
                      <span className="w-8 text-right font-mono text-[12px] text-muted">{sens}</span>
                    </div>
                  </Row>
                  <Row title="Speech to text" desc="Faster-Whisper local model">
                    <Segmented options={["tiny.en", "base.en", "small.en", "medium"]} value={stt} onChange={setStt} />
                  </Row>
                  <Row title="Push-to-talk only" desc="Disable the wake word; press Ctrl+J to speak">
                    <Toggle on={prefs.ptt} onChange={setP("ptt")} />
                  </Row>
                </Card>
              </div>

              <div>
                <SectionLabel>Speaking</SectionLabel>
                <Card className="divide-y divide-[var(--line)]">
                  {["Sonia", "Ryan", "Aria"].map((v) => (
                    <div key={v} className="flex items-center gap-3 px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setTts(v)}
                        className={cx(
                          "w-4 h-4 rounded-full border grid place-items-center",
                          tts === v ? "border-accent" : "border-white/20"
                        )}
                      >
                        {tts === v && <span className="w-2 h-2 rounded-full bg-accent" />}
                      </button>
                      <div className="flex-1 text-[13.5px]">
                        {v} <span className="text-faint text-[12px] font-mono ml-1">edge-tts · {v}Neural</span>
                      </div>
                      <Btn subtle onClick={() => previewVoice(v)}>
                        <Icon n="play" s={11} />
                        Preview
                      </Btn>
                    </div>
                  ))}
                  <Row title="Speak replies aloud" desc="Voice feedback for assistant replies">
                    <Toggle on={prefs.speak} onChange={setP("speak")} />
                  </Row>
                </Card>
              </div>
            </div>
          )}

          {tab === "Privacy" && (
            <div className="space-y-6 fade">
              <div className="rounded-xl border border-[rgba(148,196,162,.25)] bg-[rgba(148,196,162,.06)] p-4 flex gap-3.5">
                <div className="w-9 h-9 rounded-lg grid place-items-center bg-[rgba(148,196,162,.14)] text-sage flex-none">
                  <Icon n="shield" s={17} />
                </div>
                <div>
                  <div className="text-[14px] font-medium">Everything runs on this PC</div>
                  <div className="text-[12.5px] text-muted mt-0.5">
                    Models, voice, memory and screen captures stay local. The mesh only talks to paired devices on
                    trusted networks.
                  </div>
                </div>
              </div>

              <Card className="divide-y divide-[var(--line)]">
                <Row title="Local-only processing" desc="Locked on in this build">
                  <Toggle on disabled />
                </Row>
                <Row title="Confirm risky actions" desc="Ask before deleting files, killing processes or shutting down">
                  <Toggle on={prefs.confirm} onChange={setP("confirm")} />
                </Row>
                <Row title="Ask before Screen Vision" desc="Show a capture preview before anything is analyzed">
                  <Toggle on={prefs.vision} onChange={setP("vision")} />
                </Row>
                <Row title="Let mesh devices run commands" desc="Phone and remote agents can trigger routines">
                  <Toggle on={prefs.mesh} onChange={setP("mesh")} />
                </Row>
                <Row title="Learn from conversations" desc="Save useful facts to memory automatically">
                  <Toggle on={prefs.learn} onChange={setP("learn")} />
                </Row>
              </Card>

              <div>
                <SectionLabel>Data</SectionLabel>
                <Card className="divide-y divide-[var(--line)]">
                  <Row title="Memory database" desc="data/ovi.db + data/chroma/">
                    <Btn onClick={() => toast("Memory export ready")}>
                      <Icon n="download" s={13} />
                      Export
                    </Btn>
                  </Row>
                  <Row title="Wipe all memory" desc="Removes every fact and vector. This can't be undone.">
                    {wipe ? (
                      <div className="flex gap-2">
                        <Btn subtle onClick={() => setWipe(false)}>
                          Cancel
                        </Btn>
                        <button
                          type="button"
                          onClick={() => {
                            setWipe(false);
                            toast("Wipe cancelled — safe mode active");
                          }}
                          className="h-8 px-3 rounded-lg text-[12.5px] bg-rose text-[#2b0f0d] font-medium"
                        >
                          Wipe everything
                        </button>
                      </div>
                    ) : (
                      <Btn onClick={() => setWipe(true)} className="!text-rose">
                        Wipe…
                      </Btn>
                    )}
                  </Row>
                </Card>
              </div>
            </div>
          )}

          {tab === "Shortcuts" && (
            <Card className="divide-y divide-[var(--line)] fade">
              {[
                ["Summon / hide OVI", "Ctrl O"],
                ["Command bar", "Ctrl K"],
                ["Talk", "Ctrl J"],
                ["Switch views", "Ctrl 1–4"],
                ["Coding Mode", "Ctrl Alt C"],
                ["Meeting Mode", "Ctrl Alt M"],
                ["Briefing", "Ctrl Alt B"],
                ["Screen Vision", "Ctrl Alt V"],
                ["Close palette / stop", "Esc"],
              ].map(([a, k]) => (
                <div key={a} className="flex items-center justify-between px-4 h-11 text-[13.5px]">
                  <span>{a}</span>
                  <Kbd k={k} />
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
