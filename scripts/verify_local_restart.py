"""Run three independent Electron + API processes against a disposable SQLite store."""
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def verify():
    with tempfile.TemporaryDirectory(prefix="ovi-restart-") as directory:
        for stage in ("save", "recall", "forgotten"):
            env = dict(os.environ, OVI_PROJECT="", OVI_GUEST="0", HF_HUB_OFFLINE="1", SDL_AUDIODRIVER="dummy")
            subprocess.run([
                sys.executable, "-B", "-c",
                "from pathlib import Path; import sys; from scripts.verify_local_restart import run_stage; "
                "run_stage(Path(sys.argv[1]), sys.argv[2])",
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
                    assert turns == (2, 6 if stage == "recall" else 8)
            finally:
                db.close()
            print("Verified after shutdown:", stage, turns, "facts:", len(facts), flush=True)


def run_stage(storage, stage):
    import asyncio
    from contextlib import contextmanager, aclosing
    from scripts import test_desktop_chat as desktop

    server = desktop.chat_server
    checked = []

    @contextmanager
    def instrumented(local, api_port):
        # Import only after launch has configured the temporary database and private runner.
        from core.llm.ollama_client import ollama_client
        original = ollama_client.stream_chat
        chat = ollama_client.client.chat

        async def repeatable_chat(**kwargs):
            # Pin sampling for the synthetic restart suite only. Keep the real model and prompt.
            kwargs["options"] = {**kwargs.get("options", {}), "temperature": 0}
            return await chat(**kwargs)

        async def stream(messages):
            prompt = messages[-1]["content"]
            if stage == "accessibility":
                assert prompt == "Synthetic layout fixture"
                checked.append(prompt)
                yield "मराठी\n\n```text\n" + "abcdefgh" * 100 + "\n```"
                await asyncio.sleep(90)
                return
            if prompt == "Synthetic slow stream":
                yield "Partial"
                await asyncio.sleep(20)
                yield "Unexpected late reply"
                return
            if prompt == "Synthetic missing model":
                raise ConnectionError()
            if prompt == "Synthetic timeout":
                raise TimeoutError()
            if stage == "forgotten":
                context = str(messages).lower()
                assert "violet" not in context and "turquoise" not in context
            if stage == "learn-return":
                context = str(messages).lower()
                assert "cinnamon" not in context
                if len(checked) < 2:
                    assert "violet" in context
                elif len(checked) == 2:
                    assert "turquoise" in context and "violet" not in context
                else:
                    assert "violet" not in context and "turquoise" not in context
            checked.append(prompt)
            async with aclosing(original(messages)) as tokens:
                async for token in tokens:
                    yield token

        ollama_client.stream_chat = stream
        if stage in {"save", "recall", "forgotten", "learn", "learn-return"}:
            ollama_client.client.chat = repeatable_chat
        try:
            with server(local, api_port) as turns:
                yield turns
        finally:
            ollama_client.stream_chat = original
            ollama_client.client.chat = chat

    desktop.chat_server = instrumented
    desktop.launch(local=True, probe=True, storage=storage, stage=stage)
    assert len(checked) == {"recall": 2, "learn": 2, "learn-return": 5}.get(stage, 1)
    assert not any(k.startswith("core.voice") for k in sys.modules)


if __name__ == "__main__":
    verify()
