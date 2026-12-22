import { apiOrigin } from "@/lib/ovi-client";
export const localDesktop = process.env.NEXT_PUBLIC_OVI_LOCAL === "1";
export type Session = { id: string; title: string };
export type Offer = { text: string; scope: string; label: string; message_id: string };
export type Recall = { id: number; reason: string; scope: string };
export type TurnDetails = { suggestion?: Offer; used?: Recall[]; transient?: boolean };
export type HistoryLine = { role: "user" | "assistant"; content: string };

export async function streamTurn(message: string, conversation_id: string | undefined,
  signal: AbortSignal, append: (text: string) => void, warn: (text: string) => void,
  finish: (details: TurnDetails) => void): Promise<string | null> {
  const response = await fetch(apiOrigin + "/api/chat/stream", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, conversation_id }), signal,
  });
  if (!response.ok || !response.body) throw Error(response.status === 422
    ? "Check message length (1–32,000 characters)." : "Local chat unavailable. Restart the local desktop.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw Error("Connection interrupted before the turn was saved.");
      pending += value;
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const item = JSON.parse(line);
        if (item.error) throw Error(item.error);
        if (item.warning) warn(item.warning);
        if (item.delta) append(item.delta);
        if (item.done) {
          finish({ suggestion: item.suggestion, used: item.used, transient: item.transient });
          return item.memory || item.transient ? null : item.conversation_id;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
