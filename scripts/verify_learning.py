"""Prove consent, cross-language recall, revision and deletion on two disposable launches."""
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile


def verify():
    with tempfile.TemporaryDirectory(prefix="ovi-learning-") as folder:
        for stage in ("learn", "learn-return"):
            subprocess.run([
                sys.executable, "-B", "-c",
                "from pathlib import Path; import sys; from scripts.verify_local_restart import run_stage; "
                "run_stage(Path(sys.argv[1]), sys.argv[2])", folder, stage,
            ], cwd=Path(__file__).resolve().parents[1], check=True, timeout=600,
                env=dict(os.environ, OVI_PROJECT="", OVI_GUEST="0", HF_HUB_OFFLINE="1", SDL_AUDIODRIVER="dummy"))
            db = sqlite3.connect(Path(folder) / "chat.db")
            try:
                facts = db.execute("SELECT id,text FROM saved_facts ORDER BY id").fetchall()
                assert "cinnamon" not in str(facts).lower()
                if stage == "learn":
                    assert len(facts) == 7 and "violet" in facts[0][1]
                else:
                    assert len(facts) == 6 and all(key != 1 for key, _ in facts)
                    assert not db.execute("SELECT 1 FROM fact_details WHERE fact_id=1").fetchall()
                print("Verified", stage, "facts:", len(facts), flush=True)
            finally:
                db.close()


if __name__ == "__main__":
    verify()
