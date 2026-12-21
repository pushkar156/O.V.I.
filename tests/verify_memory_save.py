"""Run with python -B -m tests.verify_memory_save. Uses only temporary storage."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import AsyncMock, patch


def check_failures():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from core.api.memory import router
    from core.memory.long_term import long_term_memory, ollama_client

    app = FastAPI()
    app.include_router(router)
    collection = long_term_memory.memories
    with TestClient(app) as client:
        def expect_failure(field):
            response = client.post("/api/memory", json={field: "Synthetic test fact"})
            assert response.status_code == 503, response.status_code
            assert response.json().get("status") != "success"
            assert collection.count() == 0

        with patch.object(ollama_client, "get_embeddings", AsyncMock(return_value=[])):
            expect_failure("text")
        with patch.object(ollama_client, "get_embeddings", AsyncMock(return_value=[1.0])), \
             patch.object(collection, "add", side_effect=RuntimeError("synthetic write failure")):
            expect_failure("content")
    print("PASS: missing embedding and failed write both return 503 with zero records")


if __name__ == "__main__":
    # Import the persistent singleton in a fresh process outside the user's data tree.
    with tempfile.TemporaryDirectory() as work:
        env = dict(os.environ, PYTHONPATH=str(Path(__file__).resolve().parents[1]),
                   ANONYMIZED_TELEMETRY="False", CHROMA_PERSIST_DIR=str(Path(work) / "chroma"))
        subprocess.run([sys.executable, "-B", "-c",
                        "from tests.verify_memory_save import check_failures; check_failures()"],
                       cwd=work, env=env, check=True)
