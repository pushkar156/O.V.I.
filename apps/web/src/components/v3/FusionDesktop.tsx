"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@/lib/local-chat";
import { Icon } from "./Icons";
import { Markdown } from "./Markdown";
import { ProfileEditor } from "./Profile";
import { Continuity } from "./Continuity";
import { ProjectState } from "./ProjectState";
import { Suggestion } from "./Suggestion";
import type { ChatMessage } from "./types";
import { Preview, PreviewSidebar, Ribbon } from "./FusionPreviews";
import "./fusion.css";

const guest = process.env.NEXT_PUBLIC_OVI_GUEST === "1";
const tabs = [
  ["Chat", "msg"], ["Coding", "code"], ["Voice", "mic"], ["Screen", "monitor"],
  ["Memory", "db"], ["Settings", "sliders"],
] as const;
type Page = typeof tabs[number][0];

type Props = {
  refresh: () => Promise<void>;
  clearRecall: () => void;
  dismissOffer: (id: number, message: string) => void;
  deleteChat: (id: string) => void;
  children: ReactNode;
  electron: boolean;
  online: boolean;
  model: string;
  sessions: Session[];
  current?: string;
  loading: boolean;
  messages: ChatMessage[];
  busy: boolean;
  notice: string | null;
  send: (text: string) => void;
  reset: () => void;
  stop: () => void;
  load: (id: string) => void;
  toast: (text: string) => void;
};

function Mark() {
  return <svg width="56" height="30" viewBox="0 0 80 40" aria-hidden="true">
    <path d="M40 20C26 2 5 0 5 20S26 38 40 20 75 0 75 20 54 38 40 20Z"
      fill="none" stroke="url(#silver)" strokeWidth="9"/>
    <path d="M26 32Q32 30 40 20T54 8" stroke="url(#silver)" strokeWidth="9" fill="none"/>
  </svg>;
}

function Chat({ data, draft, edit, settings }: {
  data: Props; draft: string; edit: (value: string) => void; settings: () => void;
}) {
  const { messages, busy, loading, sessions, current, model, send, stop, toast } = data;
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!loading) {
      follow.current = true;
      input.current?.focus();
    }
  }, [current, loading]);
  useEffect(() => {
    if (feed.current && follow.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages, loading]);
  const submit = () => {
    if (!draft.trim() || busy || loading) return;
    follow.current = true;
    send(draft.trim());
    edit("");
    input.current?.focus();
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Response copied");
    } catch { toast("Copy unavailable. Select the response to copy it manually."); }
  };
  return <>
    <div className="mf-heading">
      <h1 className="truncate">{sessions.find(row => row.id === current)?.title || "New chat"}</h1>
      {current && <button title="Delete transcript" disabled={busy || loading}
        onClick={() => data.deleteChat(current)}>Delete chat</button>}
      <button title="Open settings" onClick={settings}><Icon n="sliders"/></button>
    </div>
    <div className="mf-thread" ref={feed} role="log" aria-label="Conversation" aria-busy={busy || loading}
      onScroll={e => {
        const el = e.currentTarget;
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 70;
      }}>
      {loading ? <p role="status">Opening conversation…</p> : !messages.length ?
        <div className="mf-center"><Mark/><h2>What’s on your mind?</h2>
          {!guest && <p>Ask a question or start with “Remember this” to save a fact.</p>}
          {guest ? <p>Guest chat · Temporary history is removed when you close the app.</p> : <ProfileEditor setup/>}
        </div> : messages.map(m => m.role === "user" ?
          <div key={m.id} className="mf-bubble">{m.text}</div> :
          m.role === "assistant" && <article key={m.id} data-assistant-message="">
            <strong className="mf-brand"><Mark/>OVI</strong>
            {m.details?.transient ? <div style={{whiteSpace:"pre-wrap"}}>{m.text}</div> : <Markdown text={m.text}/>}
            {!!m.details?.used?.length && <details className="mf-learn">
              <summary>Memory context · {m.details.used.length}</summary>
              {m.details.used.map(row => <p key={row.id}>#{row.id} · {row.scope} · {row.reason}</p>)}
            </details>}
            {!guest && m.details?.suggestion && m === messages.at(-1) &&
              <Suggestion offer={m.details.suggestion} refresh={data.refresh}
                dismiss={message => data.dismissOffer(m.id, message)}/>}
            {(!busy || m !== messages.at(-1)) &&
              <button className="mf-copy" onClick={() => copy(m.text)}>Copy</button>}
          </article>)}
      {busy && <p role="status"><span className="caret"/> {messages.at(-1)?.role === "user" ? "Thinking…" : "Generating…"}</p>}
    </div>
    <div className="mf-glass mf-composer">
      <textarea ref={input} aria-label="Message OVI" value={draft} readOnly={loading}
        rows={Math.min(5, draft.split("\n").length + 1)} placeholder="Message OVI"
        onChange={e => edit(e.target.value)} onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}/>
      <div className="mf-tools">
        <button title="Model details" onClick={settings}><Icon n="cpu"/>{model || "Local model"}<Icon n="chev" s={13}/></button>
        {busy ? <button className="mf-primary" onClick={stop}><Icon n="stop"/>Stop</button> :
          <button className="mf-primary mf-send" aria-label="Send" disabled={!draft.trim() || loading} onClick={submit}><Icon n="up" s={22}/></button>}
      </div>
    </div>
  </>;
}

export function FusionDesktop(props: Props) {
  const { children, online, electron, current, sessions, busy, reset, load, notice, stop } = props;
  const [page, navigate] = useState<Page>("Chat");
  const [draft, edit] = useState("");
  const [query, search] = useState("");
  const [light, setLight] = useState(false);
  const [collapsed, collapse] = useState(false);
  const palette = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  const rows = sessions.filter(s => s.title.toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (palette.current?.open || e.isComposing) return;
      if (e.key === "Escape" && busy) stop();
      if (!e.ctrlKey || e.altKey) return;
      if (/^[1-4]$/.test(e.key)) {
        e.preventDefault();
        navigate(tabs[Number(e.key) - 1][0]);
      }
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFilter("");
        palette.current?.showModal();
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [busy, stop]);

  const tab = ([name, icon]: typeof tabs[number], index: number) =>
    <button key={name} aria-current={page === name ? "page" : undefined}
      title={index < 4 ? name + " · Ctrl+" + (index + 1) : name}
      onClick={() => navigate(name)}><Icon n={icon} s={18}/>{name}</button>;

  return <div className="fusion" data-theme={light ? "light" : "dark"}>
    <svg className="absolute w-0 h-0" aria-hidden="true"><defs>
      <linearGradient id="silver" x2="100%" y2="60%">
        {["#707dac","#f0f5ff","#7585be","#44508b","#d4e0ff","#ffffff","#798bd8"].map((c,i) =>
          <stop key={c} offset={i/6} stopColor={c}/>)}
      </linearGradient>
    </defs></svg>
    <header className={electron ? "drag" : ""}>
      <button className="mf-brand no-drag" aria-label="Toggle sidebar" aria-expanded={!collapsed}
        title="Toggle sidebar" onClick={() => collapse(!collapsed)}><Mark/><span>OVI</span></button>
      <nav className="mf-glass no-drag" aria-label="Workspaces">{tabs.slice(0,4).map(tab)}</nav>
      <div className="mf-window no-drag">
        <span role="status" className={online ? "mf-online" : ""}>{guest ? "Guest" : online ? "Local" : "Offline"}</span>
        {electron && <>
          <button title="Minimize" onClick={() => window.electron.minimize()}><Icon n="minus"/></button>
          <button aria-label="Maximize or restore" title="Maximize or restore" onClick={() => window.electron.toggleMaximize()}>□</button>
          <button title="Close" onClick={() => window.electron.close()}><Icon n="x"/></button>
        </>}
      </div>
    </header>
    <div className="mf-body">
      {!collapsed && <aside>
        <div className="mf-side">
          {page === "Coding" || page === "Voice" || page === "Screen" ? <PreviewSidebar page={page}/> : <>
            <button title="New session" className="mf-outline" onClick={() => {
              reset(); edit(""); search(""); navigate("Chat");
            }}><Icon n="plus"/>New chat</button>
            <label className="mf-search"><Icon n="search"/>
              <input type="search" aria-label="Search chats" placeholder="Search chats…" value={query}
                onChange={e => search(e.target.value)}/></label>
            <h3>Recent</h3>
            <div role="group" aria-label="Conversation history">
              {rows.map(row => <button key={row.id} title={row.title} disabled={busy}
                aria-current={row.id === current ? "true" : undefined}
                onClick={() => { navigate("Chat"); if (row.id !== current) { edit(""); load(row.id); } }}>
                <span className="truncate">{row.title}</span></button>)}
              {!rows.length && <p>{props.loading ? "Loading…" : query ? "No matching chats" : "No saved chats yet"}</p>}
            </div>
          </>}
        </div>
        <footer>{tabs.slice(guest ? 5 : 4).map((item,i) => tab(item,i+4))}</footer>
      </aside>}
      <main aria-label={page}>
        <Ribbon/>
        <Ribbon bottom/>
        {page === "Memory" ? <div className="mf-memory">{children}</div> :
          page === "Chat" ? <Chat data={props} draft={draft} edit={edit} settings={() => navigate("Settings")}/> :
          page === "Settings" ? <>
            <div className="mf-heading"><h1>Settings</h1></div>
            <div className="mf-settings">
              {!guest && <Continuity current={current} clear={props.clearRecall}/>}
              {!guest && <ProjectState clearRecall={props.clearRecall}/>}
              {!guest && <ProfileEditor/>}
              <h3>{guest ? "Temporary guest session" : "Separate profiles"}</h3>
              <p>Close OVI and launch with <code>--guest</code> for a disposable chat or <code>--profile ID</code> for a separate local history.
                Omit both options to return to the original profile. Profiles share this Windows account.</p>
              <h3>Appearance</h3>
              <button className="mf-outline" onClick={() => setLight(!light)}>
                <Icon n={light ? "moon" : "sun"}/>Switch to {light ? "dark" : "light"} mode for this session</button>
              <h3>Local model</h3><strong>{props.model || "Unavailable"}</strong>
              <p>Choose an installed model at launch with <code>start_local.py --model</code>.</p>
              <h3>Shortcuts</h3><p>Ctrl + 1–4 switches workspaces. Escape stops generation. Shift + Enter adds a line.</p>
              <button className="mf-outline" onClick={() => { setFilter(""); palette.current?.showModal(); }}>Go to… <kbd>Ctrl K</kbd></button>
            </div>
          </> : <Preview key={page} page={page}/>}
      </main>
    </div>
    <dialog ref={palette} aria-label="Go to workspace" onClick={e => {
      if (e.target === e.currentTarget) palette.current?.close();
    }}>
      <input autoFocus value={filter} placeholder="Go to…" aria-label="Find a workspace" onChange={e => setFilter(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) palette.current?.querySelector<HTMLButtonElement>("button[data-page]")?.click();
        }}/>
      {tabs.filter(([name]) => !(guest && name === "Memory") && name.toLowerCase().includes(filter.toLowerCase())).map(([name, icon]) =>
        <button key={name} data-page={name} onClick={() => { palette.current?.close(); navigate(name); }}><Icon n={icon}/>{name}</button>)}
      <button onClick={() => palette.current?.close()}>Close</button>
    </dialog>
    {notice && <div className="mf-toast" role="status">{notice}</div>}
  </div>;
}
