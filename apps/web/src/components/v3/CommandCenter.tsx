"use client";

import React, { useEffect, useRef, useState } from "react";
import { cx, Icon, Kbd } from "./Icons";
import { Orb, ORB_STATES, Wave } from "./Orb";
import { Markdown } from "./Markdown";
import { Btn, ToolCard } from "./Primitives";
import { ACTIONS, ChatMessage, greeting, USER_NAME, VoiceState } from "./types";

export function CommandCenter({
  messages,
  voice,
  live,
  streamingId,
  onSend,
  onMic,
  onUndo,
  onNewChat,
  history,
  onPalette,
}: {
  messages: ChatMessage[];
  voice: VoiceState;
  live: string;
  streamingId: number | null;
  onSend: (text: string) => void;
  onMic: () => void;
  onUndo: (id: number) => void;
  onNewChat: () => void;
  history?: {
    sessions: { id: string; title: string }[];
    conversationId?: string;
    loadHistory: (id: string) => void;
    stop: () => void;
  };
  onPalette: () => void;
}) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, voice]);

  const submit = () => {
    if (!input.trim() || voice === "thinking" || voice === "speaking") return;
    onSend(input.trim());
    setInput("");
    if (taRef.current) taRef.current.style.height = "auto";
  };

  const last = messages[messages.length - 1];
  const showThinking = voice === "thinking" && (!last || last.role !== "assistant");

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="h-14 px-6 flex items-center justify-between border-b border-line flex-none">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="text-[15px] font-medium tracking-tight">Command Center</h1>
          <span className="text-[12px] text-faint truncate">
            {messages.length ? (history ? "Local session" : "Session · today") : "New session"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {history && (
            <select aria-label="Conversation history" className="bg-surface max-w-48 text-sm"
              value={history.conversationId ?? ""} disabled={streamingId !== null}
              onChange={e => history.loadHistory(e.target.value)}>
              <option disabled value="">History</option>
              {history.sessions.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
            </select>
          )}
          {history && streamingId !== null && <Btn subtle onClick={history.stop}>Stop</Btn>}
          {!history && ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSend(a.prompt)}
              title={a.hint.replace(/ /g, "+")}
              className="h-8 pl-2 pr-2.5 rounded-lg border border-line bg-surface hover:bg-surface2 hover:border-white/15 text-[12px] text-muted hover:text-ink inline-flex items-center gap-1.5 transition-colors"
            >
              <Icon n={a.icon} s={13} className="text-accent" />
              {a.label}
            </button>
          ))}
          <div className="w-px h-5 bg-line mx-1" />
          <Btn subtle onClick={onNewChat} title="New session">
            <Icon n="plus" s={14} />
            New
          </Btn>
        </div>
      </div>

      <div ref={scrollRef} className="scroll flex-1 overflow-y-auto min-h-0">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center px-10 rise">
            <Orb state={voice} size={120} onClick={onMic} title="Talk to OVI" />
            <h2 className="font-serif text-[40px] leading-none mt-9 tracking-tight">
              {greeting()}, {USER_NAME}.
            </h2>
            <p className="text-muted text-[14px] mt-3">
              {history ? "Type a message or open a saved conversation. Voice is off." : <>Say <em className="font-serif text-ink text-[16px]">Hey OVI</em>, press <Kbd k="Ctrl J" /> to talk, or pick up where you left off.</>}
            </p>
            <div className="grid grid-cols-2 gap-2.5 mt-9 w-[560px]">
              {!history && ACTIONS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSend(a.prompt)}
                  className="group text-left p-3.5 rounded-xl border border-line bg-surface hover:bg-surface2 hover:border-white/15 transition-colors flex gap-3"
                >
                  <div className="w-8 h-8 rounded-lg grid place-items-center bg-accentsoft text-accent flex-none">
                    <Icon n={a.icon} s={15} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium flex items-center justify-between">
                      {a.label}
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity">
                        <Kbd k={a.hint} />
                      </span>
                    </div>
                    <div className="text-[12px] text-faint mt-0.5">{a.desc}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-[700px] mx-auto px-6 py-7 space-y-5">
            {messages.map((m) => {
              if (m.role === "user") {
                return (
                  <div key={m.id} className="flex flex-col items-end rise">
                    <div className="max-w-[78%] bg-surface2 border border-line rounded-2xl rounded-br-md px-4 py-2.5 text-[14px] leading-relaxed">
                      {m.text}
                    </div>
                    {m.via === "voice" && (
                      <div className="text-[11px] text-faint mt-1.5 inline-flex items-center gap-1">
                        <Icon n="mic" s={11} />
                        via voice
                      </div>
                    )}
                  </div>
                );
              }
              if (m.role === "tool") {
                return (
                  <div key={m.id} className="pl-9 rise">
                    <ToolCard tool={m.tool} onUndo={() => onUndo(m.id)} />
                  </div>
                );
              }
              return (
                <div key={m.id} data-assistant-message="" className="flex gap-3 rise">
                  <div className="pt-0.5">
                    <Orb state={m.id === streamingId ? "speaking" : "idle"} size={22} />
                  </div>
                  <div className="flex-1 min-w-0 text-[14px] leading-[1.7] text-[#DCD7CF]">
                    <Markdown text={m.text} />
                    {m.id === streamingId && <span className="caret" />}
                  </div>
                </div>
              );
            })}
            {showThinking && (
              <div className="flex gap-3 items-center rise">
                <Orb state="thinking" size={22} />
                <span className="shimmer text-[13.5px]">Thinking</span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="px-6 pb-5 pt-2 flex-none">
        <div className="max-w-[700px] mx-auto">
          {voice !== "idle" && (
            <div className="mb-2.5 rounded-xl border border-line bg-black/20 px-4 py-2.5 flex items-center gap-4 pop">
              <Wave state={voice} bars={34} h={26} />
              <div className="flex-1 min-w-0">
                <div className="text-[11px] uppercase tracking-[.08em]" style={{ color: ORB_STATES[voice].c1 }}>
                  {ORB_STATES[voice].label.replace("…", "")}
                </div>
                <div className="text-[13px] text-ink truncate">
                  {voice === "listening" ? (
                    live || <span className="text-faint">Go ahead, I’m listening</span>
                  ) : voice === "thinking" ? (
                    <span className="text-muted">Working locally on Ollama</span>
                  ) : (
                    <span className="text-muted">Edge-TTS · Sonia (en-GB)</span>
                  )}
                </div>
              </div>
              {voice === "listening" && (
                <Btn subtle onClick={onMic}>
                  <Icon n="stop" s={13} />
                  Done
                </Btn>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-line bg-surface focus-within:border-white/15 focus-within:bg-surface2 transition-colors shadow-[0_8px_30px_rgba(0,0,0,.25)]">
            <div className="flex items-end gap-3 p-2.5">
              <Orb
                state={voice}
                size={34}
                onClick={onMic}
                title={voice === "listening" ? "Stop listening" : "Talk (Ctrl+J)"}
              />
              <textarea
                ref={taRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = Math.min(140, e.target.scrollHeight) + "px";
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={voice === "listening" ? "Listening…" : "Ask OVI anything, or try “remember that…”"}
                className="flex-1 bg-transparent outline-none text-[14px] leading-6 py-[5px] placeholder:text-faint"
              />
              <button
                type="button"
                onClick={submit}
                disabled={!input.trim()}
                title="Send (Enter)"
                className={cx(
                  "w-8 h-8 rounded-lg grid place-items-center transition-all",
                  input.trim() ? "bg-accent text-[#2a1a0c]" : "bg-white/5 text-faint"
                )}
              >
                <Icon n="up" s={16} sw={2} />
              </button>
            </div>
            <div className="flex items-center justify-between px-3.5 pb-2 text-[11px] text-faint">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <Kbd k="Ctrl J" />
                  voice
                </span>
                <button
                  type="button"
                  onClick={onPalette}
                  className="inline-flex items-center gap-1.5 hover:text-muted"
                >
                  <Kbd k="Ctrl K" />
                  commands
                </button>
              </div>
              <span className="inline-flex items-center gap-1.5">
                <Icon n="lock" s={11} />
                Stays on this PC
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
