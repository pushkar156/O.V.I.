"""Run two independent Electron + API processes against a disposable SQLite store."""
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def verify():
    with tempfile.TemporaryDirectory(prefix="ovi-restart-") as directory:
        for stage in ("save", "recall"):
            env = dict(os.environ, OVI_PROJECT="", HF_HUB_OFFLINE="1", SDL_AUDIODRIVER="dummy")
            subprocess.run([
                sys.executable, "-B", "-c",
                "from pathlib import Path; import sys; from scripts.test_desktop_chat import launch; "
                "launch(local=True, probe=True, storage=Path(sys.argv[1]), stage=sys.argv[2]); "
                "assert not any(k.startswith('core.voice') for k in sys.modules)",
                directory, stage,
            ], env=env, cwd=ROOT, check=True, timeout=440)
            db = sqlite3.connect(Path(directory) / "chat.db")
            try:
                facts = db.execute("SELECT text FROM saved_facts").fetchall()
                turns = db.execute("SELECT COUNT(DISTINCT conversation_id), COUNT(*) FROM messages").fetchone()
                if stage == "save":
                    assert facts == [("My preferred notebook color is violet.",)]
                    assert turns == (1, 2)
                else:
                    assert not facts
                    assert turns == (2, 4)
            finally:
                db.close()
            print("Verified after shutdown:", stage, turns, "facts:", len(facts), flush=True)


if __name__ == "__main__":
    verify()
