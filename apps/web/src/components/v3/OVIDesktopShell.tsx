"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { localDesktop, streamTurn, Session, HistoryLine } from "@/lib/local-chat";
import { apiOrigin, oviClient } from "@/lib/ovi-client";
import { cx, Icon, Kbd } from "./Icons";
import { Orb, ORB_STATES } from "./Orb";
import { CommandCenter } from "./CommandCenter";
import { FusionDesktop } from "./FusionDesktop";
import { MemoryView } from "./MemoryView";
import { SystemView } from "./SystemView";
import { SettingsView } from "./SettingsView";
import { CommandPalette } from "./CommandPalette";
import {
  ACTIONS,
  ChatMessage,
  INITIAL_DEVICES,
  INITIAL_MEMORIES,
  INITIAL_ROUTINES,
  MemoryItem,
  NAV,
  USER_NAME,
  ViewId,
  VoiceState,
} from "./types";

const DEMO_TOOLS: Record<string, { title: string; icon: string; kind: string; ms: string; undoable?: boolean; steps: string[] }> = {
  coding: {
    title: "Coding Mode",
    icon: "code",
    kind: 'arrange_windows(action="coding")',
    ms: "1.4s",
    undoable: true,
    steps: ["Launch VS Code", "Open Windows Terminal (pwsh)", "Tile VS Code & Browser", "Focus Assist → priority only"],
  },
  meeting: {
    title: "Meeting Mode",
    icon: "video",
    kind: 'meeting_mode(action="enter")',
    ms: "0.9s",
    undoable: true,
    steps: ["Mute system audio", "Minimize background windows", "Pause media", "Do Not Disturb on"],
  },
  brief: {
    title: "Briefing compiled",
    icon: "sun",
    kind: 'briefing.compose(scope="today")',
    ms: "2.1s",
    steps: ["Check local schedule", "Summarize system status", "Tally focus time"],
  },
  vision: {
    title: "Screen captured & analyzed",
    icon: "eye",
    kind: "screen_vision(display=1)",
    ms: "2.6s",
    steps: ["Captured primary display", "Ran moondream locally", "Prepared summary"],
  },
  mute: {
    title: "Muted system audio",
    icon: "volumeX",
    kind: "toggle_system_mute()",
    ms: "0.1s",
    undoable: true,
    steps: ["Speakers → muted"],
  },
  unmute: {
    title: "Unmuted system audio",
    icon: "volume",
    kind: "toggle_system_mute()",
    ms: "0.1s",
    steps: ["System audio restored"],
  },
};

function pickFallbackKey(text: string): string {
  const t = text.toLowerCase();
  if (/screen|vision|look at|see this/.test(t)) return "vision";
  if (/meeting/.test(t)) return "meeting";
  if (/coding|code mode|dev mode/.test(t)) return "coding";
  if (/brief|morning|today/.test(t)) return "brief";
  if (/unmute/.test(t)) return "unmute";
  if (/mute/.test(t)) return "mute";
  if (/^remember|remember that/.test(t)) return "remember";
  return "fallback";
}

export function OVIDesktopShell() {
  const [view, setView] = useState<ViewId>("chat");
  const [voice, setVoice] = useState<VoiceState>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingId, setStreamingId] = useState<number | null>(null);
  const [live, setLive] = useState("");
  const [palette, setPalette] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>(localDesktop ? [] : INITIAL_MEMORIES);
  const [project, setProject] = useState("");
  const [muted, setMuted] = useState(false);
  const [backendOnline, setBackendOnline] = useState(false);
  const [model, setModel] = useState("");
  const [loading, setLoading] = useState(localDesktop);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [isElectron, setIsElectron] = useState(false);

  const [sessions, setSessions] = useState<Session[]>([]);
  const active = useRef<AbortController | null>(null);
  const selection = useRef(0);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  }, []);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastT.current) clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    setIsElectron(typeof window !== "undefined" && Boolean(window.electron));
  }, []);

  useEffect(() => {
    oviClient
      .getHealth()
      .then(data => {
        setBackendOnline(true);
        if (localDesktop) setModel(data.model);
      })
      .catch(() => setBackendOnline(false));

    if (localDesktop) return;
    oviClient.onMessage((data) => {
      if (data?.type === "wake") {
        setVoice("listening");
        setLive("Wake word detected…");
        later(() => setVoice("idle"), 3000);
      }
    });
  }, [later]);

  const refreshMemories = useCallback(async () => {
    try {
      const { data } = await axios.get(apiOrigin + "/api/memory", { timeout: 10000 });
      setProject(data.project);
      setMemories(data.items.map((row: {id: number; text: string; scope: string; source: string; updated: string}) => ({
        id: row.id, text: row.text, source: row.source, when: new Date(row.updated).toLocaleString(),
        cat: row.scope === "personal" ? "Preference" : "Project", pinned: false, uses: 0,
      })));
    } catch {
      setMemories([]);
      toast("Could not load local memory.");
    }
  }, [toast]);

  useEffect(() => { if (localDesktop) refreshMemories(); }, [refreshMemories]);

  const loadHistory = useCallback(async (id: string) => {
    if (active.current) return;
    const ticket = ++selection.current;
    setLoading(true);
    try {
      const rows: HistoryLine[] = await oviClient.getChatHistory(id);
      if (ticket !== selection.current) return;
      setConversationId(id);
      setMessages(rows.map((line, index): ChatMessage => line.role === "user"
        ? { id: index, role: "user", text: line.content, via: "text" }
        : { id: index, role: "assistant", text: line.content }));
    } catch {
      if (ticket === selection.current) toast("Could not load local history.");
    } finally {
      if (ticket === selection.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!localDesktop) return;
    let live = true;
    oviClient.getChatSessions().then((rows: Session[]) => {
      if (!live) return;
      setSessions(rows);
      if (rows.length && selection.current === 0) return loadHistory(rows[0].id);
      setLoading(false);
    }).catch(() => {
      if (live) {
        setLoading(false);
        toast("Could not load local conversations.");
      }
    });
    return () => { live = false; active.current?.abort(); };
  }, [loadHistory, toast]);

  const updTool = (id: number, patch: Partial<{ progress: number; undone: boolean }>) => {
    setMessages((ms) => ms.map((m) => (m.id === id && m.role === "tool" ? { ...m, tool: { ...m.tool, ...patch } } : m)));
  };

  const streamReply = useCallback(
    (id: number, full: string) => {
      setVoice("speaking");
      setStreamingId(id);
      setMessages((m) => [...m, { id, role: "assistant", text: "" }]);
      let n = 0;
      const iv = setInterval(() => {
        n += 5;
        setMessages((m) => m.map((x) => (x.id === id && x.role === "assistant" ? { ...x, text: full.slice(0, n) } : x)));
        if (n >= full.length) {
          clearInterval(iv);
          later(() => {
            setVoice("idle");
            setStreamingId(null);
          }, 450);
        }
      }, 18);
      timers.current.push(iv as unknown as ReturnType<typeof setTimeout>);
    },
    [later]
  );

  const run = useCallback(
    async (text: string, via: "text" | "voice" = "text") => {
      if (!text.trim() || active.current) return;
      setView("chat");
      setPalette(false);
      const uid = Date.now();
      setMessages((m) => [...m, { id: uid, role: "user", text, via }]);
      setVoice("thinking");

      if (localDesktop) {
        ++selection.current;
        const controller = new AbortController();
        active.current = controller;
        const replyId = uid + 1;
        let answer = "";
        setStreamingId(replyId);
        const display = (value: string) => {
          if (active.current !== controller) return;
          setMessages(rows => [...rows.filter(row => row.id !== replyId),
            { id: replyId, role: "assistant", text: value }]);
        };
        try {
          const id = await streamTurn(text, conversationId, controller.signal, part => {
            answer += part;
            display(answer);
          }, toast, details => {
            if (active.current === controller) setMessages(rows => rows.map(row =>
              row.id === replyId && row.role === "assistant" ? { ...row, details } : row));
          });
          if (active.current !== controller) return;
          if (id === null) {
            await refreshMemories();
            return;
          }
          setConversationId(id);
          setBackendOnline(true);
          setSessions(rows => [{ id, title: rows.find(row => row.id === id)?.title || text.slice(0, 64) },
            ...rows.filter(row => row.id !== id)]);
        } catch (error) {
          const offline = error instanceof TypeError;
          const reason = controller.signal.aborted ? "Stopped." : offline
            ? "Local backend disconnected. Restart the local desktop."
            : error instanceof Error ? error.message : "Local chat failed.";
          if (offline && !controller.signal.aborted) setBackendOnline(false);
          display(answer && !/memory changed/i.test(reason) ? answer + "\n\n" + reason : reason);
        } finally {
          if (active.current === controller) {
            active.current = null;
            setStreamingId(null);
            setVoice("idle");
          }
        }
        return;
      }

      try {
        const res = await oviClient.chat(text, conversationId);
        setBackendOnline(true);
        if (res?.conversation_id) setConversationId(res.conversation_id);
        if (res?.tool_executed) {
          setMessages((m) => [
            ...m,
            {
              id: uid + 1,
              role: "tool",
              tool: {
                title: res.tool_executed,
                icon: "sparkle",
                kind: `${res.tool_executed}()`,
                ms: "0.4s",
                progress: 1,
                steps: ["Executed via Sentinel Core"],
              },
            },
          ]);
        }
        streamReply(uid + 2, res?.response || "Done.");
        return;
      } catch {
        setBackendOnline(false);
      }

      // Offline / UI preview fallback
      const key = pickFallbackKey(text);
      let delay = 500;
      const toolDef = DEMO_TOOLS[key];
      if (toolDef) {
        const tid = uid + 1;
        setMessages((m) => [...m, { id: tid, role: "tool", tool: { ...toolDef, progress: 0, routineKey: key } }]);
        toolDef.steps.forEach((_, i) => later(() => updTool(tid, { progress: i + 1 }), delay + 320 * (i + 1)));
        delay += 320 * toolDef.steps.length + 350;
        if (key === "mute" || key === "meeting") later(() => setMuted(true), delay - 200);
        if (key === "unmute") later(() => setMuted(false), delay - 200);
      }

      const fallbackReply =
        key === "coding"
          ? "Coding mode is set. **VS Code** and your browser are tiled cleanly."
          : key === "meeting"
          ? "You're meeting-ready. Audio is muted and background clutter is minimized."
          : "Core backend at `localhost:8000` is currently offline — start `OVI.bat` or `python -m core.main` to connect the live Ollama brain.";

      later(() => streamReply(uid + 2, fallbackReply), delay);
    },
    [conversationId, later, streamReply, refreshMemories, toast]
  );

  const onMic = useCallback(async () => {
    if (localDesktop) return toast("Microphone disabled in local chat.");
    if (voice === "listening") {
      try {
        const blob = await oviClient.stopRecording();
        setVoice("thinking");
        setLive("");
        const data = await oviClient.sendVoiceCommand(blob);
        if (data?.text) {
          run(data.text, "voice");
          return;
        }
      } catch {
        // Fallback if backend voice endpoint is offline
      }
      setVoice("idle");
      setLive("");
      return;
    }

    if (voice !== "idle") return;
    setView("chat");
    setVoice("listening");
    setLive("Listening…");
    try {
      await oviClient.startRecording();
    } catch {
      toast("Microphone unavailable — check permissions");
      setVoice("idle");
      setLive("");
    }
  }, [voice, run, toast]);

  const onUndo = (id: number) => {
    const msg = messages.find((m) => m.id === id);
    updTool(id, { undone: true });
    if (msg && msg.role === "tool" && ["mute", "meeting"].includes(msg.tool.routineKey || "")) {
      setMuted(false);
    }
    toast("Reverted — windows and settings restored");
  };

  const previewVoice = (v: string) => {
    if (voice !== "idle") return;
    toast(`${v}: “Hi ${USER_NAME}, this is how I'll sound.”`);
    setVoice("speaking");
    later(() => setVoice("idle"), 2000);
  };

  const newChat = () => {
    setLoading(false);
    ++selection.current;
    active.current?.abort();
    active.current = null;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setMessages([]);
    setConversationId(undefined);
    setVoice("idle");
    setStreamingId(null);
    setLive("");
  };

  useEffect(() => {
    if (localDesktop) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (e.key === "Escape") {
        if (active.current) active.current.abort();
        else if (palette) setPalette(false);
        else if (voice === "listening") onMic();
      }
      if (e.ctrlKey && !e.altKey && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        setView(NAV[Number(e.key) - 1].id);
      }
      if (e.ctrlKey && k === "j") {
        e.preventDefault();
        onMic();
      }
      if (e.ctrlKey && e.altKey) {
        const map: Record<string, string> = { c: "coding", m: "meeting", b: "brief", v: "vision" };
        const a = ACTIONS.find((x) => x.id === map[k]);
        if (a && voice === "idle") {
          e.preventDefault();
          run(a.prompt);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette, voice, onMic, run]);

  const handleMinimize = () => {
    if (typeof window !== "undefined" && window.electron?.minimize) {
      window.electron.minimize();
    } else {
      toast("Minimize (Electron window)");
    }
  };

  const handleClose = () => {
    if (typeof window !== "undefined" && window.electron?.close) {
      window.electron.close();
    } else {
      toast("Hide to system tray (Ctrl+O to summon)");
    }
  };

  if (localDesktop) {
    return (
      <FusionDesktop
        electron={isElectron} online={backendOnline} model={model} toast={toast} notice={toastMsg}
        sessions={sessions} current={conversationId} loading={loading} messages={messages}
        busy={streamingId !== null} send={run} stop={() => active.current?.abort()}
        load={loadHistory} reset={newChat} refresh={refreshMemories}
        deleteChat={async id => {
          if (active.current || !window.confirm("Delete this transcript? Saved facts and existing backups will remain.")) return;
          try {
            await axios.delete(apiOrigin + "/api/chat/history/" + encodeURIComponent(id));
            setSessions(rows => rows.filter(row => row.id !== id));
            newChat();
          } catch { toast("Transcript could not be deleted."); }
        }}
        dismissOffer={id => setMessages(rows => rows.map(row =>
          row.id === id && row.role === "assistant" ?
            { ...row, details: { ...row.details, suggestion: undefined } } : row))}
      >
        <MemoryView local={{ project, refreshMemories }} memories={memories} setMemories={setMemories} toast={toast} />
      </FusionDesktop>
    );
  }

  const meshOnline = INITIAL_DEVICES.filter((d) => d.status === "online").length;
  const current = NAV.find((n) => n.id === view) || NAV[0];

  return (
    <div className="fixed inset-0 flex flex-col">
      <div
        className={cx(
          "relative w-full h-full flex flex-col overflow-hidden",
          isElectron ? "window" : "bg-[rgba(18,16,20,0.88)] backdrop-blur-2xl"
        )}
      >
        {/* ---- Top bar (Electron drag bar or Web header) ---- */}
        <div className={cx("h-11 flex items-center pl-3.5 border-b border-line flex-none relative", isElectron && "drag", !isElectron && "pr-4")}>
          <div className="flex items-center gap-2.5 min-w-0 w-[220px]">
            <Orb state={voice} size={16} />
            <span className="text-[13px] font-semibold tracking-[.14em]">OVI</span>
            <span className="text-faint text-[12px]">/</span>
            <span className="text-muted text-[12.5px] truncate">{current.label}</span>
          </div>

          <div className="absolute left-1/2 -translate-x-1/2">
            <button
              type="button"
              onClick={() => setPalette(true)}
              className="no-drag h-[28px] w-[340px] px-2.5 rounded-lg bg-white/[.04] border border-line hover:bg-white/[.07] flex items-center gap-2 text-[12.5px] text-faint transition-colors"
            >
              <Icon n="search" s={13} />
              <span className="flex-1 text-left">Search or run a command</span>
              <Kbd k="Ctrl K" />
            </button>
          </div>

          <div className="ml-auto flex items-center h-full">
            {muted && (
              <button
                type="button"
                onClick={() => run("Unmute")}
                title="System audio muted — click to unmute"
                className="no-drag h-6 px-2 mr-2 rounded-md bg-[rgba(229,128,122,.12)] text-rose text-[11px] inline-flex items-center gap-1"
              >
                <Icon n="volumeX" s={12} />
                Muted
              </button>
            )}
            <span className={cx("text-[11px] text-faint inline-flex items-center gap-1.5", isElectron && "mr-3")}>
              <span className={cx("w-1.5 h-1.5 rounded-full", backendOnline ? "bg-sage" : "bg-accent")} />
              {backendOnline ? "Local" : "Standby"}
            </span>
            {isElectron && (
              <>
                <button
                  type="button"
                  title="Minimize"
                  onClick={handleMinimize}
                  className="no-drag w-[46px] h-full grid place-items-center text-muted hover:bg-white/[.06] hover:text-ink transition-colors"
                >
                  <Icon n="minus" s={15} />
                </button>
                <button
                  type="button"
                  title="Close to tray"
                  onClick={handleClose}
                  className="no-drag w-[46px] h-full grid place-items-center text-muted hover:bg-[#C42B1C] hover:text-white transition-colors rounded-tr-[9px]"
                >
                  <Icon n="x" s={15} />
                </button>
              </>
            )}
          </div>
        </div>

          <div className="flex flex-1 min-h-0">
            {/* ---- Sidebar ---- */}
            <aside className="w-[212px] flex-none border-r border-line flex flex-col p-2.5">
              <nav className="space-y-0.5">
                {NAV.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setView(n.id)}
                    className={cx(
                      "group w-full h-9 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors",
                      view === n.id ? "bg-white/[.07] text-ink" : "text-muted hover:text-ink hover:bg-white/[.035]"
                    )}
                  >
                    <Icon n={n.icon} s={15} className={view === n.id ? "text-accent" : ""} />
                    <span className="flex-1 text-left">{n.label}</span>
                    <span className="opacity-0 group-hover:opacity-100 text-[10.5px] font-mono text-faint">
                      {n.key.replace("Ctrl ", "^")}
                    </span>
                  </button>
                ))}
              </nav>

              <div className="mt-6 px-2.5 text-[11px] uppercase tracking-[.08em] text-faint mb-1.5">Routines</div>
              <div className="space-y-0.5">
                {INITIAL_ROUTINES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => voice === "idle" && run(r.prompt)}
                    className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[12.5px] text-muted hover:text-ink hover:bg-white/[.035] transition-colors"
                  >
                    <Icon n={r.icon} s={14} className="text-faint" />
                    <span className="flex-1 text-left">{r.name}</span>
                    <Icon n="play" s={10} className="text-faint" />
                  </button>
                ))}
              </div>

              <div className="mt-auto space-y-2">
                <button
                  type="button"
                  onClick={() => setView("system")}
                  className="w-full text-left rounded-xl border border-line bg-surface p-3 hover:bg-surface2 transition-colors"
                >
                  <div className="flex items-center justify-between text-[11.5px] text-muted mb-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Icon n="wifi" s={12} />
                      Mesh
                    </span>
                    <span className="text-sage">{meshOnline} online</span>
                  </div>
                  <div className="flex gap-1.5">
                    {INITIAL_DEVICES.filter((d) => d.id !== "pc").map((d) => (
                      <span
                        key={d.id}
                        title={d.name}
                        className={cx(
                          "w-7 h-7 rounded-lg grid place-items-center",
                          d.status === "online" ? "bg-white/[.06] text-muted" : "bg-white/[.02] text-faint opacity-50"
                        )}
                      >
                        <Icon n={d.icon} s={13} />
                      </span>
                    ))}
                  </div>
                </button>

                <div className="flex items-center gap-2.5 px-2 py-1.5">
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#F2A65A] to-[#B9ABF2] grid place-items-center text-[12px] font-semibold text-[#251a10]">
                    P
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px]">{USER_NAME}</div>
                    <div className="text-[11px] text-faint">Local profile</div>
                  </div>
                </div>
              </div>
            </aside>

            {/* ---- Main ---- */}
            <main className="flex-1 min-w-0 relative">
              {view === "chat" && (
                <CommandCenter
                  messages={messages}
                  voice={voice}
                  live={live}
                  streamingId={streamingId}
                  onSend={(t) => voice === "idle" && run(t)}
                  onMic={onMic}
                  onUndo={onUndo}
                  onNewChat={newChat}
                  history={localDesktop ? { sessions, conversationId, loadHistory,
                    stop: () => active.current?.abort() } : undefined}
                  onPalette={() => setPalette(true)}
                />
              )}
              {view === "memory" && <MemoryView local={localDesktop ? { project, refreshMemories } : undefined} memories={memories} setMemories={setMemories} toast={toast} />}
              {view === "system" && <SystemView toast={toast} />}
              {view === "settings" && (
                <SettingsView onRun={(p) => voice === "idle" && run(p)} toast={toast} previewVoice={previewVoice} />
              )}
            </main>
          </div>

          {/* ---- Status bar ---- */}
          <div className="h-7 flex-none border-t border-line px-3.5 flex items-center gap-4 text-[11px] text-faint">
            <span
              className="inline-flex items-center gap-1.5"
              style={{ color: voice === "idle" ? undefined : ORB_STATES[voice].c1 }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: ORB_STATES[voice].c1 }} />
              {ORB_STATES[voice].label}
            </span>
            <span className="font-mono">qwen2.5:7b</span>
            <span>{memories.length} memories</span>
            <span className="ml-auto inline-flex items-center gap-1.5">
              <Icon n="lock" s={11} />
              All processing on-device
            </span>
            <span className="font-mono">v3.0-alpha</span>
          </div>

          {palette && (
            <CommandPalette
              onClose={() => setPalette(false)}
              onRun={(p) => voice === "idle" && run(p)}
              onNav={setView}
            />
          )}

          {toastMsg && (
            <div className="absolute bottom-11 left-1/2 -translate-x-1/2 z-50 pop">
              <div className="px-3.5 h-9 rounded-full bg-[rgba(40,37,42,.96)] border border-white/10 shadow-xl text-[12.5px] flex items-center gap-2">
                <Icon n="check" s={13} className="text-sage" sw={2.2} />
                {toastMsg}
              </div>
            </div>
          )}
      </div>
    </div>
  );
}
