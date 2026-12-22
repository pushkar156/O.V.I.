import json
import sqlite3

import pytest
from fastapi.testclient import TestClient

from core.memory import explicit, database


@pytest.fixture
def client(local_store, monkeypatch):
    async def vector(text):
        return [1., 0.]

    async def stream(messages):
        yield "OK"

    monkeypatch.setattr(explicit.ollama_client, "get_embeddings", vector)
    monkeypatch.setattr(explicit.ollama_client, "stream_chat", stream)
    with TestClient(local_store) as api:
        yield api


def turn(client, message, cid=None):
    result = client.post("/api/chat/stream", json={"message": message, "conversation_id": cid})
    return [json.loads(line) for line in result.text.splitlines()]


def test_types_and_correction_history(client, monkeypatch):
    monkeypatch.setenv("OVI_PROJECT", "demo")
    for text, kind in [("I prefer tea", "preference"), ("My goal is to run", "goal"),
                       ("My friend is Sam", "person"), ("We decided on SQL", "decision"),
                       ("My city is Pune", "fact")]:
        row = client.post("/api/memory", json=dict(text=text, scope="project")).json()
        assert row["kind"] == kind and row["confirmed"] == row["created"]
        assert row["reference"] and not row["pinned"] and not row["expires"]
    changed = client.patch(f"/api/memory/{row['id']}", json=dict(text="I live in Goa")).json()
    assert changed["created"] == row["created"] and changed["corrections"] == [changed["updated"]]
    assert "Pune" not in str(changed)


def test_backfill_is_idempotent(local_store):
    with TestClient(local_store):
        pass
    with sqlite3.connect(database.engine.url.database) as db:
        db.execute("INSERT INTO saved_facts VALUES (42,'personal','I prefer tea','[1,0]','Chat','2025-01-01 12:00:00')")
    for _ in range(2):
        with TestClient(local_store) as api:
            row, = api.get("/api/memory").json()["items"]
            assert row["reference"] == "legacy:42" and row["kind"] == "preference"
