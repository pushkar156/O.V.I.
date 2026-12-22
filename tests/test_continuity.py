import json
import sqlite3

import pytest
from fastapi.testclient import TestClient

from core.memory import database, explicit


@pytest.fixture
def client(local_store, monkeypatch):
    async def stream(messages):
        yield "Synthetic response"

    monkeypatch.setattr(explicit.ollama_client, "stream_chat", stream)
    with TestClient(local_store) as api:
        yield api


def send(api, question, cid=None):
    result = api.post("/api/chat/stream", json=dict(message=question, conversation_id=cid))
    assert result.is_success
    return [json.loads(line) for line in result.text.splitlines()]


def allow(api, cid, enabled=True, **changes):
    return api.post("/api/continuity/access/" + cid, json=dict(allowed=enabled, **changes))


def test_scope_retention_and_revocation(client, monkeypatch):
    monkeypatch.setenv("OVI_PROJECT", "one")
    cid = send(client, "Chosen ink is blue")[-1]["conversation_id"]
    send(client, "Chosen ink is red")
    query = "Search chats: ink"
    assert "No matching" in send(client, query)[0]["delta"]
    assert allow(client, cid, days=7).is_success
    answer, done = send(client, query)
    assert "blue" in answer["delta"] and "red" not in answer["delta"] and done["transient"]
    assert len(client.get("/api/chat/sessions").json()) == 2
    monkeypatch.setenv("OVI_PROJECT", "one-copy")
    assert allow(client, cid).status_code == 404
    assert "blue" not in send(client, query)[0]["delta"]
    monkeypatch.setenv("OVI_PROJECT", "one")
    assert allow(client, cid, False).is_success
    assert "blue" not in send(client, query)[0]["delta"]
    assert allow(client, cid).is_success
    with sqlite3.connect(database.engine.url.database) as db:
        db.execute("UPDATE recall_policy SET expires='2000-01-01'")
    assert "blue" not in send(client, query)[0]["delta"]
    assert not client.get("/api/chat/history/" + cid).json()
    monkeypatch.setenv("OVI_GUEST", "1")
    assert client.get("/api/continuity").status_code == 403
    assert "error" in send(client, query)[0]
