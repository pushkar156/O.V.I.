import {useEffect, useState} from "react";
import axios from "axios";
import {apiOrigin} from "@/lib/ovi-client";

const api = apiOrigin + "/api/project-state";
const labels = {goal:"Goal", milestones:"Milestones", blockers:"Blockers", verified:"Last verified work", next_action:"Next action"};
type Key = keyof typeof labels;
type Plan = Record<Key,string> & {status:string; recall:boolean};
type Snapshot = {project:string; revision:number; updated:string|null; plan:Plan};

export function ProjectState({clearRecall}: {clearRecall:()=>void}) {
  const [snapshot, set] = useState<Snapshot>();
  const [message, report] = useState("");
  const [busy, lock] = useState(false);
  useEffect(() => {
    let live = true;
    axios.get(api).then(r => { if (live) set(r.data); }).catch(() => report("Project record unavailable."));
    return () => { live = false; };
  }, []);
  if (!snapshot) return <p role="status">{message}</p>;
  const {plan, revision, project, updated} = snapshot;
  async function save(clear=false) {
    if (clear && !window.confirm("Clear this project record? Chats and saved memories will remain.")) return;
    lock(true);
    try {
      const response = await axios.post(api + (clear ? "/clear" : ""), clear ? {project, revision} : {project,revision,plan});
      set(response.data);
      clearRecall();
      report(clear ? "Record cleared." : "Project saved.");
    } catch (error) {
      const detail = axios.isAxiosError(error) && error.response?.data?.detail;
      report(typeof detail === "string" ? detail : "Check the goal, verified result and sensitive text. Reopen Settings to reload.");
    } finally { lock(false); }
  }
  return <details className="mf-learn">
    <summary>Project record · {project || "Personal"}</summary>
    <p>Use --project NAME at launch to choose a project. Notes are yours to verify. They grant no file, Git or action permissions.</p>
    <fieldset disabled={busy} style={{minWidth:0}}>
      {(Object.keys(labels) as Key[]).map(key => <label className="mf-row" key={key}>{labels[key]}
        <input maxLength={500} value={plan[key]} onChange={e => set({...snapshot,plan:{...plan,[key]:e.target.value}})}/>
      </label>)}
      <label className="mf-row">Status
        <select value={plan.status} onChange={e => set({...snapshot,plan:{...plan,status:e.target.value}})}>
          {["planned","started","postponed","failed","completed"].map(status => <option key={status}>{status}</option>)}
        </select>
      </label>
      <button aria-pressed={plan.recall} onClick={() => set({...snapshot,plan:{...plan,recall:!plan.recall}})}>
        Use this record for resume · {plan.recall ? "On" : "Off"}
      </button>
      <p>Independent of chat access. Save to apply changes.</p>
      <div className="mf-row">
        <button onClick={() => save()}>Save project</button>
        <button onClick={() => save(true)}>Clear record</button>
      </div>
    </fieldset>
    {updated && <small>Revision {revision} · {new Date(updated).toLocaleString()}</small>}
    <p role="status">{message}</p>
  </details>;
}
