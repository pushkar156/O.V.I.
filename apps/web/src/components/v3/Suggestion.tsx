import { useState } from "react";
import axios from "axios";
import { apiOrigin } from "@/lib/ovi-client";
import type { Offer } from "@/lib/local-chat";

export function Suggestion({ offer, refresh, dismiss }: {
  offer: Offer; refresh: () => Promise<void>; dismiss: (message: string) => void;
}) {
  const [text, setText] = useState(offer.text);
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function commit(pause = false) {
    setBusy(true);
    setError("");
    try {
      if (pause) await axios.post(apiOrigin + "/api/learning", { paused: true });
      else await axios.post(apiOrigin + "/api/learning/approve", {
        message_id: offer.message_id, scope: offer.scope, text,
      });
      await refresh();
      dismiss(pause ? "Suggestions paused" : "Saved to Memory");
    } catch (e) {
      setError(axios.isAxiosError(e) && typeof e.response?.data?.detail === "string"
        ? e.response.data.detail : "Could not confirm. Check Memory before retrying.");
    } finally { setBusy(false); }
  }
  return <section className="mf-learn" aria-label="Suggested memory">
    <small>Remember this? · {offer.label}</small>
    <div className="mf-row">{editing ?
      <input aria-label="Edit suggested memory" autoFocus value={text} onChange={e => setText(e.target.value)}/> : text}</div>
    <div className="mf-row">
      <button disabled={busy || !text.trim()} onClick={() => commit()}>Save</button>
      <button disabled={busy} onClick={() => edit(!editing)}>{editing ? "Preview" : "Edit"}</button>
      <button disabled={busy} onClick={() => dismiss("Skipped · No memory saved")}>Skip</button>
      <button disabled={busy} onClick={() => commit(true)}>Pause suggestions</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
