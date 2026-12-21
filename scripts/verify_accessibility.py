"""Exercise the real desktop at multiple sizes without accessing user data or devices."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile


if __name__ == "__main__":
    # Keep ownership of temporary files outside the Windows process that opens SQLite.
    with tempfile.TemporaryDirectory(prefix="ovi-accessibility-") as folder:
        subprocess.run([
            sys.executable, "-B", "-c",
            "from pathlib import Path; import sys; from scripts.verify_local_restart import run_stage; "
            "run_stage(Path(sys.argv[1]), 'accessibility')", folder,
        ], cwd=Path(__file__).resolve().parents[1], check=True, timeout=440,
            env=dict(os.environ, OVI_PROJECT="", OVI_GUEST="0", HF_HUB_OFFLINE="1", SDL_AUDIODRIVER="dummy"))
    print("PASS: temporary storage removed")
