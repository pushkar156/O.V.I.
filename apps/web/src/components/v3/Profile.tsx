"use client";

import axios from "axios";
import { useEffect, useState } from "react";
import { apiOrigin } from "@/lib/ovi-client";

const options = {
  language: ["Match message", "English", "Marathi", "Marathi + English"],
  tone: ["Warm", "Neutral", "Formal"],
  length: ["Concise", "Balanced", "Detailed"],
  level: ["Adaptive", "Beginner", "Technical"],
};
type Profile = { name: string; revision: number } & Record<keyof typeof options, string>;
const endpoint = apiOrigin + "/api/profile";

export function ProfileEditor({ setup = false }: { setup?: boolean }) {
  const [data, setData] = useState<Profile>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reset, setReset] = useState(false);

  useEffect(() => {
    // Let the short local read finish when navigating away. Ignore stale results.
    let mounted = true;
    axios.get<Profile>(endpoint, { timeout: 5000 })
      .then(res => { if (mounted) setData(res.data); })
      .catch(() => { if (mounted) setError("Profile unavailable. Check local storage."); });
    return () => { mounted = false; };
  }, []);

  async function save(next: Profile, confirmed = confirm) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await axios.post<Profile>(endpoint, { ...next, confirm_conflict: confirmed }, { timeout: 10000 });
      setData(response.data);
      setSaved(true);
      setConfirm(false);
    } catch (err) {
      const detail = axios.isAxiosError(err) && err.response?.data?.detail;
      setConfirm(typeof detail === "string" && detail.startsWith("A saved fact"));
      setError(typeof detail === "string" ? detail : "Could not save. Use a name with letters and no commands.");
    } finally { setBusy(false); }
  }

  if (!data) return error ? <p role="alert">{error}</p> : null;
  if (setup && data.revision) return null;
  return <form className="mf-profile" onSubmit={e => { e.preventDefault(); save(data); }}>
    <strong>{setup ? "What should OVI call you?" : "Personal profile"}</strong>
    <p>Saved on this device only. You can change it in Settings.</p>
    {!setup && <p>Changing or clearing a name excludes earlier context from future answers.
      Original chats and saved facts stay visible. Manage facts in Memory.</p>}
    <label>Preferred name
      <input value={data.name} maxLength={64} disabled={busy} autoComplete="off"
        onChange={e => { setData({...data, name:e.target.value}); setConfirm(false); setSaved(false); }}/>
    </label>
    {!setup && <div className="grid gap-x-4 sm:grid-cols-2">
      {(Object.keys(options) as (keyof typeof options)[]).map(key =>
        <label key={key}>{({language:"Reply language", tone:"Tone", length:"Reply length", level:"Technical depth"})[key]}
          <select disabled={busy} value={data[key]} onChange={e => {
            setData({...data, [key]:e.target.value}); setSaved(false);
          }}>
            {options[key].map(value => <option key={value}>{value}</option>)}
          </select>
        </label>)}
    </div>}
    <div className="mf-actions">
      <button className="mf-primary" disabled={busy || (setup && !data.name.trim())}>{busy ? "Saving…" : confirm ? "Confirm profile priority" : "Save profile"}</button>
      {setup && <button type="button" disabled={busy} onClick={() => save({...data,name:""})}>Skip</button>}
      {!setup && <>
        <button type="button" disabled={busy} onClick={() => { setData({...data,name:""}); setSaved(false); setConfirm(false); }}>Clear name</button>
        <button type="button" disabled={busy} onClick={() => setReset(!reset)}>Reset profile</button>
      </>}
    </div>
    {reset && <div className="mf-actions">
      <button type="button" disabled={busy} className="mf-outline" onClick={() => {
        setReset(false);
        save({name:"", revision:data.revision, tone:"Warm", language:"Match message", length:"Balanced",
          level:"Adaptive"}, true);
      }}>Confirm reset of name and style</button>
    </div>}
    {error ? <p role="alert">{error}</p> : saved && <p role="status">Profile saved</p>}
  </form>;
}
