"""Conflicting project decisions in one isolated database across three real launches."""
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="ovi-continuity-") as folder:
        for stage, name in [("first", "atlas"), ("second", "atlas-copy"), ("return", "atlas")]:
            subprocess.run([
                sys.executable, "-B", "-c",
                "from pathlib import Path; import sys; from scripts.test_desktop_chat import launch; "
                "launch(local=True, probe=True, storage=Path(sys.argv[1]), stage=sys.argv[2]); "
                "assert not any(k.startswith('core.voice') for k in sys.modules)",
                folder, "continuity-" + stage,
            ], cwd=Path(__file__).resolve().parents[1], check=True, timeout=440,
                env=dict(os.environ, OVI_PROJECT=name, OVI_GUEST="0", HF_HUB_OFFLINE="1", SDL_AUDIODRIVER="dummy"))
        db = sqlite3.connect(Path(folder) / "chat.db")
        try:
            assert db.execute("SELECT count(*) FROM messages").fetchone() == (4,)
            assert dict(db.execute("SELECT device_source,allowed FROM conversations c JOIN recall_policy p "
                                   "ON c.id=p.conversation_id")) == {"project:atlas":0, "project:atlas-copy":1}
        finally:
            db.close()
    print("PASS: scoped recall, no transcript copies, restart, revocation and cleanup")
