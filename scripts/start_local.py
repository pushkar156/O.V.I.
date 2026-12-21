"""Opt-in Windows desktop with only the local chat API."""
import argparse
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.test_desktop_chat import MODEL, ROOT, launch

def profile_storage(root, profile=None, guest=False):
    if guest:
        return None  # A disposable database inside the launcher's temporary directory.
    base = root / "data" / "local"
    if not profile:
        return base
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}", profile):
        raise ValueError("Use a short profile ID with letters, digits, hyphens or underscores.")
    location = base / "profiles" / ("user-" + profile.lower())
    if location.resolve() != base.resolve() / "profiles" / location.name or (location / "chat.db").is_symlink():
        raise ValueError("Profile directory must be local and independent.")
    return location


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default=MODEL, help="Exact installed Ollama tag")
    parser.add_argument("--project", default="", help="Project name for isolated chats and project facts")
    parser.add_argument("--probe", action="store_true", help="Test an isolated turn and exit")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--guest", action="store_true", help="Start a separate disposable session")
    mode.add_argument("--profile", help="Open a separate local profile by ID")
    args = parser.parse_args()
    if args.project and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}", args.project.strip()):
        parser.error("Use a project name of up to 64 letters, numbers, spaces, dots, underscores or hyphens.")
    os.environ["OVI_PROJECT"] = "" if args.guest else args.project.strip().casefold()
    os.environ["OVI_GUEST"] = "1" if args.guest else "0"
    try:
        launch(local=True, model=args.model, probe=args.probe,
               storage=None if args.probe else profile_storage(ROOT, args.profile, args.guest))
    except (OSError, RuntimeError, TimeoutError, ValueError) as exc:
        sys.exit(f"Local desktop startup failed: {exc}")
