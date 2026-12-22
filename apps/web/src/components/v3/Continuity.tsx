import { useEffect, useState } from "react";
import axios from "axios";
import { apiOrigin } from "@/lib/ovi-client";

type Chat = {id:string; title:string; allowed:boolean; expires:string|null};
type Policy = {project:string; chats:Chat[]};
type Evidence = {source:string; kind:string; value:string; chat:string};
const api = apiOrigin + "/api/continuity";

export function Continuity({current, clear}: {current?:string; clear:()=>void}) {
  const [data, set] = useState<Policy>();
  const [error, report] = useState("");
  const [busy, lock] = useState(false);
  const [items, show] = useState<Evidence[]>();
  useEffect(() => {
    let active = true;
    axios.get(api).then(r => { if (active) set(r.data); }).catch(() => report("History access unavailable."));
    return () => { active = false; };
  }, []);
  async function change(chat:Chat, allowed:boolean, days?:number) {
    if (days && !window.confirm("Delete this transcript after " + days + " days? Saved facts and backups stay separate.")) return;
    lock(true);
    show(undefined);
    report("");
    try {
      await axios.post(api + "/access/" + chat.id, {allowed, days});
      clear();
      set((await axios.get(api)).data);
    } catch { report("Check your history settings and reopen Settings."); }
    finally { lock(false); }
  }
  return <section className="mf-learn">
    <h3>Continuity · {data?.project || "Personal"}</h3>
    <p>Choose chats for cross-chat recall. Recent messages still work inside their own chat. Use --guest at launch for temporary private chats.</p>
    <p>Try “Where did we stop?” or “What did we decide yesterday?” Use “Search chats: launch” for exact wording. Recall answers stay out of transcripts.</p>
    <p>Expired transcripts are deleted on the next local access to this project.</p>
    {error && <p role="alert">{error}</p>}
    {data && <details>
      <summary>History access · {data.chats.filter(c => c.allowed).length} allowed</summary>
      {!data.chats.length && <p>Send a message to create a chat first.</p>}
      {data.chats.map(c => <div className="mf-row" key={c.id}>
        <button disabled={busy} aria-pressed={c.allowed} onClick={() => change(c,!c.allowed)}>
          {c.allowed ? "Revoke" : "Allow"} · {c.id.slice(0,8)}
        </button>
        <span>{c.id === current && "Current · "}{c.title}</span>
        <select disabled={busy} aria-label={"Retention " + c.id.slice(0,8)} value=""
          onChange={e => change(c,c.allowed,Number(e.target.value))}>
          <option value="" disabled>{c.expires ? "Until " + new Date(c.expires).toLocaleDateString() : "Keep until deleted"}</option>
          <option value="0">Keep indefinitely</option>
          {[1,7,30,90].map(n => <option key={n} value={n}>Delete in {n} days</option>)}
        </select>
      </div>)}
    </details>}
    <div className="mf-row">
      <button disabled={busy} onClick={async () => {
        if (items) { show(undefined); return; }
        lock(true);
        try { show((await axios.get(api + "/summary")).data); }
        catch { report("Could not read the allowed history."); }
        finally { lock(false); }
      }}>{items ? "Close summary" : "Review summary"}</button>
    </div>
    {items && <div>
      <small>Derived from your allowed messages. Use “Correction: Decision: …” in the source chat to replace its latest decision.</small>
      {!items.length && <p>No decisions, questions or tasks found.</p>}
      {items.map((r,i) => <p key={i}><strong>{r.kind}</strong> · {r.value}<br/>
        <small>{r.source} · {data?.chats.find(c => c.id === r.chat)?.title}</small></p>)}
    </div>}
  </section>;
}
