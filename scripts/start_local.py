"""Opt-in Windows desktop with only the local chat API."""
import argparse
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.test_desktop_chat import MODEL, ROOT, launch

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default=MODEL, help="Exact installed Ollama tag")
    parser.add_argument("--project", default="", help="Project name for isolated chats and project facts")
    parser.add_argument("--probe", action="store_true", help="Test an isolated turn and exit")
    args = parser.parse_args()
    if args.project and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}", args.project.strip()):
        parser.error("Use a project name of up to 64 letters, numbers, spaces, dots, underscores or hyphens.")
    os.environ["OVI_PROJECT"] = args.project.strip().casefold()
    try:
        launch(local=True, model=args.model, probe=args.probe,
               storage=None if args.probe else ROOT / "data" / "local")
    except (OSError, RuntimeError, TimeoutError) as exc:
        sys.exit(f"Local desktop startup failed: {exc}")
