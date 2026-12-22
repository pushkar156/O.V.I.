# 🚀 O.V.I. Desktop Sentinel: Startup Guide

Follow these steps to initialize the O.V.I. Command Center. This guide is updated for the **V3 Ecosystem Sentinel** architecture.

---

## 🛠️ Prerequisites
Before starting, ensure the following are installed and configured:
- [ ] **Ollama**: Local AI engine (Must be running for reasoning and vision).
- [ ] **Python 3.10+**: Core logic and system tools.
- [ ] **Node.js**: Powers the HUD and Desktop interface.
- [ ] **FFmpeg**: Required for voice processing. (Configured in `core/config.py`).

---

## 📦 Step 0: Setup & Dependencies
Before launching, you must install the required libraries for both the Brain (Python) and the Face (Node.js).

### **1. Python Backend Setup**
Create a virtual environment and install all dependencies:
```powershell
# Create virtual environment
python -m venv venv

# Activate it
.\venv\Scripts\activate

# Install core libraries
pip install -r requirements.txt
```

### **2. Node.js Dashboard & Frame Setup**
Install dependencies for both the Electron frame and the Next.js HUD:
```powershell
# 1. Install Electron dependencies (Root)
npm ci
npm ci --prefix apps/web
# Optional mobile build
npm ci --prefix apps/mobile
```


---

## ⚡ Step 1: Intelligence Setup (Neural Engine)

O.V.I. V2 uses high-performance models for reasoning, vision, and memory.

### **1. Start the Ollama Service**
If Ollama is not already running in your system tray:
```powershell
ollama serve
```

### **2. Pull Required Models**
Run these once to ensure your local brain has all its lobes:
```powershell
# Reasoning Engine (Logic & Tools)
ollama pull qwen2.5:7b

# Embedding Engine (Memory & Knowledge)
ollama pull nomic-embed-text

# Vision Engine (Screen Analysis)
ollama pull moondream
```

### **3. Verify & Test**
Check if the models are loaded correctly:
```powershell
ollama list

# Optional: Quick logic check
ollama run qwen2.5:7b "Are you ready, Sentinel?"
```

---

## Step 2 — Verify the checkout

Use Python 3.12 on Windows and the virtual environment created above. The smoke test requires a local qwen3.5:4b model and free ports 3000 and 8000. It runs a stateless turn in an isolated Electron profile without activating voice, tools or personal memory.

```powershell
venv/Scripts/python.exe -m pip install -r requirements-test.txt
venv/Scripts/python.exe -B -m pytest tests
venv/Scripts/python.exe -B -m tests.verify_memory_save
venv/Scripts/python.exe -B scripts/test_desktop_chat.py
# Three isolated launches with local Qwen and disposable SQLite storage
venv/Scripts/python.exe -B scripts/verify_local_restart.py
# Exercise Midnight Fusion with a synthetic stream in a temporary desktop profile
venv/Scripts/python.exe -B scripts/verify_accessibility.py
npm run build --prefix apps/web
```

The restart check uses real local answers for recall, correction and deletion.
It sets temperature to zero in the isolated test runner for reproducibility.
Ordinary chat still uses the model's sampling defaults and wording can vary.
It injects a slow stream, timeout and unavailable model for repeatable recovery checks.
The accessibility check opens and resizes an Electron window. The smallest tested
window is 800×600. The check also covers 1024×768, 1200×800 and maximized in
both themes at 100%, 125% and 150% Electron zoom. It checks keyboard focus,
accessible names, simulated input composition, reduced motion, selected text
contrast pairs and control bounds. Windows display settings stay unchanged.
Physical IME and screen-reader operation require separate manual testing.

## Local chat without voice or system tools

From a prepared Windows checkout run `venv/Scripts/python.exe -B scripts/start_local.py --model qwen3.5:4b`.

### Personal profiles in the local desktop

Confirm a preferred name in a new chat or skip setup. Settings lets you edit the name,
language, tone, response length and technical level. Choose **Save profile** after editing
or clearing the name. Reset requires confirmation. Changes apply to subsequent requests.
The local model receives these preferences separately from recent messages and optional
saved facts. No model training is required. A one-turn nickname leaves the profile intact.

The default profile, history and facts live in `data/local/chat.db`. Changing the name
keeps original transcripts and facts visible while excluding older conversation context
and superseded name references from model retrieval. Use Memory to review or remove
old facts. If retrieval is unavailable the app can still use the profile, but new fact
writes require the local embedding model.

- Use `--profile demo` for an independent persistent database under `data/local/profiles/user-demo/`.
- Use `--guest` for a fresh temporary database removed on normal exit. Guest sessions
  cannot save lasting profiles or memories. A crash may leave temporary files behind.
- Omit both options to reopen the default profile. Close and relaunch to switch.
  These databases share a Windows account and provide no separate login or encryption.
- `--project NAME` scopes chats and project facts inside a profile. It grants no file access.

For an isolated desktop check, run `venv/Scripts/python.exe -B scripts/verify_profile.py SECOND_TAG`
with a second installed local chat model tag. This launches two temporary test windows,
changes model between launches and checks the saved name in English and Marathi.
Run `venv/Scripts/python.exe -B scripts/verify_local_restart.py` separately for memory recovery.

### Local startup behavior

Choose an exact installed tag from `ollama list`. The default is qwen3.5:4b.
Add `--probe` for an isolated synthetic turn. Close the window to stop this run.
The local launcher chooses free loopback ports, uses a private loopback Ollama instance,
and isolates the Next build and Electron profile. It never clears occupied ports or runs dependency sync.

The local launcher streams replies as they arrive. Use Stop or Escape to cancel.
Only completed turns are saved under `data/local/chat.db`. The most recently updated
conversation reopens on startup. Choose History for an older session or New for a fresh one.
The smoke test uses temporary data instead.

### Learning with your approval

Install `nomic-embed-text` in Ollama for local memory. Use `--project "Example"` to name a project
without granting access to any files. Each project has its own conversations and project facts.
Personal facts apply across projects. This launcher uses its own SQLite database, separate from legacy Chroma data.

- `Remember this: My preferred ink is violet` saves a personal preference.
- `Remember project: Use tabs for indentation` saves a project preference.
- `Edit memory #1: My preferred ink is blue` and `Forget #1` use the number shown in Memory.
- Use Teach OVI, Edit or Forget in Memory to manage the same records.

Try “I prefer concise replies” or “मला चहा आवडतो”. OVI checks for clear first-person
statements in English and Marathi. Recognition is rule-based and covers selected phrases.
Review the exact text and scope, edit before saving, skip, or pause suggestions. With
a project selected, start with “For this project, I prefer…” to limit the suggestion.
Skipping leaves the conversation intact. The same wording in recent messages can suppress
repeat offers. Pausing suggestions still allows explicit saves and recall. Use guest mode
for temporary chats without access to your saved facts.

Memory supports type, scope and source filters, pinning, expiry in local time, editing,
deletion previews and plain JSON export of up to 500 matching facts. Type a category in
the search field to filter by type. Pinning boosts relevant matches. Expiration excludes
a record from retrieval and leaves it available for review. Rebuild search regenerates
local embeddings from the saved facts. If embeddings are offline, memory numbers and
keywords still work for lookup. Open Memory context under a reply to see which records
were supplied and why. An ambiguous correction may require editing the specific entry.

Editing or forgetting excludes linked turns from future model context. Legacy turns without
dependency records use a conservative cutoff. Delete chat removes a transcript separately.
Neither action erases independent exports or backups. Restoring an old backup can restore
forgotten information. The local database and exports are unencrypted. Keep them private.
Avoid credentials. Sensitive-input detection is best effort.

Use `venv/Scripts/python.exe -B scripts/verify_learning.py` for two isolated desktop launches
with synthetic preferences, deterministic local sampling, restart, correction and deletion.

### Resume a project in local chat

Run `venv/Scripts/python.exe -B scripts/start_local.py --project atlas` to
select a named project. Reopen with the same name and profile to resume it.
The name selects a local history and grants no access to files or Git.
Without a project the current scope is Personal.

1. Write a message such as “We decided on violet. Next step: compare samples.”
   OVI recognizes explicit statements including “Decision:”, “Open question:”,
   “Postponed:”, “Blocker:” and “Completed:”. Use a separate sentence or line for each.
2. Open Settings → Continuity → History access. Allow individual chats.
   Every chat starts excluded from cross-chat recall. Revoke access there to
   stop future lookup. The current thread still uses its own recent messages.
   Use `--guest` for a separate temporary session without cross-chat recall.
3. Try “Where did we stop?”, “What did we decide yesterday?” or “Continue from
   there.” in a new chat. Dates use the local day the message was recorded.
   Use YYYY-MM-DD to specify a date. “Search chats: violet” finds literal
   matches in eligible user messages. “Chat summary” shows dated statements.
   Answers cite the first eight characters of chat and turn IDs. These local
   lookups do not generate new transcript entries or execute actions.
4. To revise the latest decision in that chat write “Correction: Decision: amber”.
   The derived summary updates from the original messages. Literal search still
   shows historical wording until the chat is revoked or deleted. Existing
   answers and exported copies are separate from future lookup.
5. Settings → Project record stores a goal, status, milestones, blockers,
   user-verified results and the next action. Resume access for this record
   is separate from chat access. Toggle it and save to apply. Clearing the
   record preserves chats. A completed goal requires a verified result.

Retention is per transcript. The chosen period starts when you set it. Expired
chats are removed on launch or the next chat access in that project. No background
cleanup runs while closed. Separately saved facts, project records and backups remain.
Use `venv/Scripts/python.exe -B scripts/verify_continuity.py` to test three
isolated Electron launches with conflicting project choices and revocation.

## Step 3 — Normal desktop startup

Run the following from the project root. Electron starts the backend and dashboard. Leave ports 3000 and 8000 free. Normal startup uses persistent data and can download and activate wake-word components. The separate OVI.bat launcher requests elevation, stops processes on those ports and synchronizes dependencies.

```powershell
$env:SERVER_HOST = "127.0.0.1"
$env:DEFAULT_MODEL = "qwen3.5:4b"
npm run electron
```

Agent connections remain disabled until you configure a unique private OVI_TOKEN. Replace any earlier public development default. Keep secrets out of Git.

---

## 🎧 Step 4: Sentinel Verification
Once the system is operational, verify the "Sentinel Glass" state:

- **Summon Key**: Press `Ctrl + O` to show/hide the sentinel window.
- **Visual Identity**: You should see the **Obsidian Glass** UI with glowing states.
- **System Tool Check**: Ask O.V.I. *"List my top CPU processes"* to verify Administrator tool access.
- **Voice Wake**: Say *"Hey OVI"* to test the wake-word engine.

---

## ❓ Troubleshooting
- **"Permission Denied" in Tools**: Ensure you ran `core/main.py` or the `.bat` file as **Administrator**.
- **Wake Word Errors**: On Windows, we use `onnxruntime` instead of `tflite-runtime`. Ensure you've run `pip install onnxruntime`.
- **Port 8000 Busy**: Another instance of O.V.I. is likely running. Check your task manager or system tray.

---

<div align="center">
  <b>System Status: <span style="color: #00ff00">OPERATIONAL</span></b><br/>
  <i>"I am active and monitoring. Standing by for your command, Commander."</i>
</div>

