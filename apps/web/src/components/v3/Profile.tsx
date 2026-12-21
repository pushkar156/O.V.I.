"use client";

import axios from "axios";
import { useEffect, useState } from "react";
import { apiOrigin } from "@/lib/ovi-client";

type Profile = { name: string; revision: number };
const endpoint = apiOrigin + "/api/profile";

export function ProfileEditor({ setup = false }: { setup?: boolean }) {
  const [data, setData] = useState<Profile>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    axios.get<Profile>(endpoint, { signal: controller.signal, timeout: 5000 })
      .then(res => setData(res.data))
      .catch(() => { if (!controller.signal.aborted) setError("Profile unavailable. Check local storage."); });
    return () => controller.abort();
  }, []);

  async function save(next: Profile) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await axios.post<Profile>(endpoint, { ...next, confirm_conflict: confirm }, { timeout: 10000 });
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
    <label>Preferred name
      <input value={data.name} maxLength={64} disabled={busy} autoComplete="off"
        onChange={e => { setData({...data, name:e.target.value}); setConfirm(false); setSaved(false); }}/>
    </label>
    <div className="mf-actions">
      <button className="mf-primary" disabled={busy || !data.name.trim()}>{busy ? "Saving…" : confirm ? "Confirm profile priority" : "Save profile"}</button>
      {setup && <button type="button" disabled={busy} onClick={() => save({...data,name:""})}>Skip</button>}
    </div>
    {error ? <p role="alert">{error}</p> : saved && <p role="status">Profile saved</p>}
  </form>;
}
