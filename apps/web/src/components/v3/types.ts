export type VoiceState = "idle" | "listening" | "thinking" | "speaking";
export type ViewId = "chat" | "memory" | "system" | "settings";

export interface ToolPayload {
  title: string;
  icon: string;
  kind: string;
  ms: string;
  undoable?: boolean;
  undone?: boolean;
  progress: number;
  steps: string[];
  routineKey?: string;
}

export type ChatMessage =
  | { id: number; role: "user"; text: string; via: "voice" | "text" }
  | { id: number; role: "tool"; tool: ToolPayload }
  | { id: number; role: "assistant"; text: string; details?: import("@/lib/local-chat").TurnDetails };

export type MemoryCategory = "Preference" | "Person" | "Project" | "Routine" | "Fact";

export interface MemoryItem {
  id: number;
  cat: MemoryCategory;
  text: string;
  source: string;
  when: string;
  pinned: boolean;
  uses: number;
}

export interface MeshDevice {
  id: string;
  name: string;
  role: string;
  icon: string;
  status: "host" | "online" | "offline";
  lat: number | null;
  detail: string;
}

export interface RoutineItem {
  id: string;
  name: string;
  icon: string;
  on: boolean;
  prompt: string;
  triggers: string[];
  steps: string[];
}

export const USER_NAME = "Pushkar";

export const NAV: { id: ViewId; label: string; icon: string; key: string }[] = [
  { id: "chat", label: "Command Center", icon: "msg", key: "Ctrl 1" },
  { id: "memory", label: "Memory", icon: "db", key: "Ctrl 2" },
  { id: "system", label: "System & Mesh", icon: "activity", key: "Ctrl 3" },
  { id: "settings", label: "Routines & Settings", icon: "sliders", key: "Ctrl 4" },
];

export const ACTIONS = [
  {
    id: "coding",
    label: "Coding Mode",
    icon: "code",
    hint: "Ctrl Alt C",
    prompt: "Coding mode",
    desc: "Editor + terminal, notifications held",
  },
  {
    id: "meeting",
    label: "Meeting Mode",
    icon: "video",
    hint: "Ctrl Alt M",
    prompt: "Meeting mode",
    desc: "Mute, tidy windows, Do Not Disturb",
  },
  {
    id: "brief",
    label: "Morning Briefing",
    icon: "sun",
    hint: "Ctrl Alt B",
    prompt: "Give me my briefing",
    desc: "Calendar, inbox and focus at a glance",
  },
  {
    id: "vision",
    label: "Screen Vision",
    icon: "eye",
    hint: "Ctrl Alt V",
    prompt: "Look at my screen — why is this test failing?",
    desc: "Ask about whatever is on screen",
  },
];

export const EXTRA_ACTIONS = [
  { id: "mute", label: "Mute system audio", icon: "volumeX", prompt: "Mute system audio" },
  { id: "sys", label: "System health check", icon: "cpu", prompt: "What's using my RAM right now?" },
  { id: "wind", label: "Wind Down", icon: "moon", prompt: "Wind down" },
];

export const CATS: Record<MemoryCategory, string> = {
  Preference: "#F2A65A",
  Person: "#E99BB5",
  Project: "#8FB9E3",
  Routine: "#94C4A2",
  Fact: "#C2B5F7",
};

export const INITIAL_MEMORIES: MemoryItem[] = [
  { id: 1, cat: "Preference", text: "Likes concise answers — expand only when asked.", source: "Learned from chat", when: "3 weeks ago", pinned: true, uses: 214 },
  { id: 2, cat: "Project", text: "O.V.I. lives at D:/Pushkar/Pushkar/Personal Projects/Ovi — Electron shell with a Python sidecar for tools.", source: "Learned from VS Code", when: "2 weeks ago", pinned: true, uses: 96 },
  { id: 3, cat: "Person", text: "Meera is the design lead; weekly design sync on Tuesdays at 5:30 PM.", source: "Calendar", when: "10 days ago", pinned: false, uses: 31 },
  { id: 4, cat: "Routine", text: "Starts work around 9:30 AM and wants the briefing before the first meeting.", source: "Learned from usage", when: "1 month ago", pinned: false, uses: 22 },
  { id: 5, cat: "Fact", text: "Primary display is a 34\" ultrawide; laptop screen sits to the left.", source: "Display probe", when: "1 month ago", pinned: false, uses: 48 },
  { id: 6, cat: "Preference", text: "Plays the “Deep Focus” playlist on Spotify during coding mode.", source: "Learned from chat", when: "2 weeks ago", pinned: false, uses: 17 },
  { id: 7, cat: "Project", text: "Uses qwen2.5:7b for chat and nomic-embed-text for embeddings via Ollama.", source: "Learned from chat", when: "2 weeks ago", pinned: false, uses: 9 },
  { id: 8, cat: "Routine", text: "Wind-down at 11 PM: close chat apps, dim screens, queue a sleep timer.", source: "Routine editor", when: "3 weeks ago", pinned: false, uses: 19 },
  { id: 9, cat: "Fact", text: "Home Wi-Fi is a trusted network for the device mesh.", source: "Mesh setup", when: "1 month ago", pinned: false, uses: 40 },
  { id: 10, cat: "Preference", text: "Speak replies aloud only when headphones are connected.", source: "Settings", when: "1 month ago", pinned: false, uses: 77 },
];

export const INITIAL_DEVICES: MeshDevice[] = [
  { id: "pc", name: "Main PC", role: "This PC · host", icon: "laptop", status: "host", lat: null, detail: "Windows 11 · localhost:8000" },
  { id: "phone", name: "OVI Mobile", role: "Companion PWA", icon: "phone", status: "online", lat: 12, detail: "Connected · on Wi-Fi" },
  { id: "chrome", name: "Chrome Extension", role: "Profile 1", icon: "puzzle", status: "online", lat: 2, detail: "Manifest V3 · planned V3.4" },
  { id: "studio", name: "Studio PC", role: "Remote agent", icon: "monitor", status: "online", lat: 4, detail: "Mesh agent ready" },
  { id: "ipad", name: "Tablet", role: "OVI Mobile", icon: "phone", status: "offline", lat: null, detail: "Last seen 2 days ago" },
];

export const INITIAL_ROUTINES: RoutineItem[] = [
  {
    id: "coding",
    name: "Coding Mode",
    icon: "code",
    on: true,
    prompt: "Coding mode",
    triggers: ["“coding mode”", "Ctrl Alt C"],
    steps: ["Launch VS Code", "Open Windows Terminal · pwsh", "Tile VS Code & Browser", "Focus Assist → priority only"],
  },
  {
    id: "meeting",
    name: "Meeting Mode",
    icon: "video",
    on: true,
    prompt: "Meeting mode",
    triggers: ["“meeting mode”", "Ctrl Alt M"],
    steps: ["Mute system audio", "Minimize non-meeting windows", "Pause media", "Do Not Disturb on"],
  },
  {
    id: "brief",
    name: "Morning Briefing",
    icon: "sun",
    on: true,
    prompt: "Give me my briefing",
    triggers: ["Weekdays · 9:30 AM", "“good morning”"],
    steps: ["Read today’s schedule", "Summarize system status", "Speak the summary aloud"],
  },
  {
    id: "wind",
    name: "Wind Down",
    icon: "moon",
    on: false,
    prompt: "Wind down",
    triggers: ["Daily · 11:00 PM"],
    steps: ["Close Slack & Teams", "Night light → 40%", "Dim displays to 30%", "Sleep timer · 45 min"],
  },
];

export function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
