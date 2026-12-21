"""Two real, isolated desktop launches. Supply another installed local model tag."""
import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def verify(second_model):
    with tempfile.TemporaryDirectory(prefix="ovi-profile-") as folder:
        for stage, model in [("profile", "qwen3.5:4b"), ("profile-return", second_model)]:
            subprocess.run([
                sys.executable, "-B", "-c",
                "from pathlib import Path; import sys; from scripts.test_desktop_chat import launch; "
                "launch(local=True, probe=True, storage=Path(sys.argv[1]), stage=sys.argv[2], model=sys.argv[3]); "
                "assert not any(k.startswith('core.voice') for k in sys.modules)",
                folder, stage, model,
            ], env=dict(os.environ, OVI_PROJECT="", OVI_GUEST="0", HF_HUB_OFFLINE="1",
                        SDL_AUDIODRIVER="dummy"), cwd=ROOT, check=True, timeout=440)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("second_model", help="Installed local model tag for the second launch")
    verify(parser.parse_args().second_model)
