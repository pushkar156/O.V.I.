import { useEffect, useState } from "react";
import axios from "axios";
import { apiOrigin } from "@/lib/ovi-client";

export type Fact = {
  id: number; text: string; source: string; scope: string; updated: string;
  reference: string; created: string; confirmed: string; corrections: string[];
  kind: string; pinned: boolean; expires?: string;
};

const api = apiOrigin + "/api/";
const date = (iso: string) => new Date(iso).toLocaleString();
const kinds = ["fact", "preference", "person", "goal", "decision"];

export function MemoryDesk({ facts, project, refresh }: {
  facts: Fact[]; project: string; refresh: () => Promise<void>;
}) {
  const [q, query] = useState("");
  const [scope, filterScope] = useState("");
  const [source, filterSource] = useState("");
  const [selected, select] = useState<number>();
  const [draft, setDraft] = useState<Partial<Fact>>();
  const [preview, review] = useState<Fact[]>([]);
  const [paused, pause] = useState<boolean>();
  const [busy, working] = useState(false);
  const [status, report] = useState("");
  const [until, setUntil] = useState("");
  const visible = facts.filter(f => (!scope || f.scope === scope) && (!source || f.source === source) &&
    [f.text, f.kind, f.reference, "#" + f.id].join(" ").toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const current = visible.find(f => f.id === selected) || visible[0];
  useEffect(() => {
    axios.get(api + "learning").then(r => pause(r.data.paused)).catch(() => report("Suggestion status unavailable."));
  }, []);
  useEffect(() => setUntil(""), [current?.id]);
  async function run(action: () => Promise<unknown>, success: string) {
    if (busy) return;
    working(true);
    report("");
    try {
      await action();
      setDraft(undefined);
      review([]);
      await refresh();
      report(success);
    } catch (e) {
      const detail = axios.isAxiosError(e) && e.response?.data?.detail;
      report(typeof detail === "string" ? detail : "Could not confirm. Refresh and check Memory before retrying.");
    } finally { working(false); }
  }
  const versions = (rows: Fact[]) => ({ versions: Object.fromEntries(rows.map(r => [r.id, r.updated])) });
  function change(values: object) {
    return run(() => axios.post(api + "memory-controls/change/" + current.id,
      { expected: current.updated, ...values }), "Memory updated.");
  }
  async function download() {
    const { data } = await axios.post(api + "memory-controls/export", versions(visible));
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ovi-memories.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function save() {
    if (!draft) return;
    const body = { text: draft.text, kind: draft.kind || undefined,
      scope: draft.scope === "personal" ? "personal" : "project", expected: draft.updated };
    const { data } = draft.id ? await axios.patch(api + "memory/" + draft.id, body)
      : await axios.post(api + "memory", body);
    select(data.id);
    query(""); filterScope(""); filterSource("");
  }
  return <div className="mf-desk">
    <div className="mf-heading"><h1>Memory</h1>
      <button className="mf-outline" disabled={busy} onClick={() => { review([]); setDraft({text:"",scope:"personal"}); }}>Teach OVI</button>
    </div>
    <p role="status">{status}</p>
    <fieldset disabled={busy} className="mf-learn">
      <div className="mf-row">
        <button disabled={paused === undefined} onClick={() => run(async () => {
          const result = await axios.post(api + "learning", { paused: !paused });
          pause(result.data.paused);
        }, paused ? "Suggestions resumed." : "Suggestions paused. Explicit saves still work.")}>
          {paused ? "Resume suggestions" : "Pause suggestions"}
        </button>
        <button onClick={() => run(async () => pause((await axios.get(api + "learning")).data.paused), "Refreshed.")}>Refresh</button>
        <button onClick={() => run(() => axios.post(api + "memory-controls/rebuild"), "Local search rebuilt.")}>Rebuild search</button>
      </div>
      <small>Confirmed facts only · Pausing stops new suggestions. Chat history stays separate.</small>
      {draft ? <div className="mf-row">
        <input autoFocus aria-label="Memory text" value={draft.text} maxLength={1000}
          onChange={e => setDraft({...draft, text:e.target.value})}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing && draft.text?.trim()) run(save,"Saved."); }}/>
        <select aria-label="Memory type" value={draft.kind || ""} onChange={e => setDraft({...draft,kind:e.target.value})}>
          <option value="">Auto type</option>{kinds.map(k => <option key={k}>{k}</option>)}
        </select>
        <select aria-label="Memory scope" disabled={!!draft.id} value={draft.scope} onChange={e => setDraft({...draft,scope:e.target.value})}>
          <option value="personal">Personal</option>{project && <option value={"project:" + project}>{project}</option>}
        </select>
        <button disabled={!draft.text?.trim()} onClick={() => run(save, "Saved.")}>Save</button>
        <button onClick={() => setDraft(undefined)}>Cancel</button>
      </div> : null}
      <div className="mf-row">
        <input placeholder="Search memories…" aria-label="Search memories" value={q} onChange={e => query(e.target.value)}/>
        <select aria-label="Filter by scope" value={scope} onChange={e => filterScope(e.target.value)}>
          <option value="">All scopes</option><option value="personal">Personal</option>
          {project && <option value={"project:" + project}>{project}</option>}
        </select>
        <select aria-label="Filter by source" value={source} onChange={e => filterSource(e.target.value)}>
          <option value="">All sources</option>{["Memory","Suggestion","Chat"].map(s => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div className="mf-row">
        <small>{visible.length} matching</small>
        <button disabled={!visible.length || visible.length > 500} onClick={() => {
          if (window.confirm("Export " + visible.length + " matching facts as unencrypted JSON? This file will remain after forgetting.")) {
            run(download, "Plain JSON export requested. Keep it private.");
          }
        }}>Export matches (.json)</button>
        <button disabled={!visible.length || visible.length > 500} onClick={() => review(visible)}>Review deletion</button>
      </div>
      {!!preview.length && <section aria-label="Confirm deletion">
        <strong>Forget these {preview.length} memories?</strong>
        <p>Existing transcripts, exports and backups remain. Delete chats separately.</p>
        {preview.map(f => <p key={f.id}>#{f.id} · {f.scope} · {f.text}</p>)}
        <div className="mf-row">
          <button onClick={() => review([])}>Cancel</button>
          <button onClick={() => run(() => axios.post(api + "memory-controls/delete", versions(preview)), "Forgotten.")}>Confirm deletion</button>
        </div>
      </section>}
    </fieldset>
    {current && <div className="mf-columns">
      <div className="mf-learn">{visible.map(f =>
        <button className="mf-fact" key={f.id} aria-pressed={f.id === current.id}
          onClick={() => select(f.id)}><small>#{f.id} · {f.scope} · {f.kind}{f.pinned && " · pinned"}</small><br/>{f.text}</button>)}</div>
      <fieldset className="mf-learn" disabled={busy}>
        <strong>{current.text}</strong>
        <p>#{current.id} · {current.kind} · {current.scope}</p>
        <small>{current.source} · {current.reference}</small>
        <p>Created {date(current.created)} · Confirmed {date(current.confirmed)}</p>
        <p>Updated {date(current.updated)}</p>
        {!!current.corrections.length && <p>Corrections · {current.corrections.map(date).join(", ")}</p>}
        <p>{current.expires ? (Date.parse(current.expires) <= Date.now() ? "Expired " : "Expires ") + date(current.expires) : "No expiry"}</p>
        <div className="mf-row">
          <button onClick={() => { setDraft(current); review([]); }}>Edit</button>
          <button onClick={() => change({pinned: !current.pinned})}>{current.pinned ? "Unpin" : "Pin"}</button>
          <button onClick={() => review([current])}>Forget</button>
        </div>
        <div className="mf-row">
          <input aria-label="Local expiry" type="datetime-local" value={until} onChange={e => setUntil(e.target.value)}/>
          <button disabled={!until} onClick={() => change({expires: new Date(until).toISOString()})}>Set expiry</button>
          {current.expires && <button onClick={() => change({expires:null})}>Clear expiry</button>}
        </div>
      </fieldset>
    </div>}
  </div>;
}
