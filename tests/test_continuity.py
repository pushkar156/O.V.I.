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


def test_summary_sources_correction_and_dates(client):
    cid = send(client, "We decided on lilac. Open question: Which shade? Next step: Compare samples.")[-1]["conversation_id"]
    assert not client.get("/api/continuity/summary").json()
    allow(client, cid)
    text = send(client, "Chat summary today")[0]["delta"]
    assert all(s in text for s in ["lilac", "Which shade?", "Compare samples", cid[:8], "turn "])
    assert "Synthetic response" not in text
    send(client, "Correction: Decision: amber", cid)
    text = send(client, "Summarize our chats")[0]["delta"]
    assert "amber" in text and "lilac" not in text
    assert "Which date" in send(client, "/summary 03/04")[0]["delta"]
    assert "No matching" in send(client, "/summary yesterday")[0]["delta"]
    assert client.delete("/api/chat/history/" + cid).is_success
    assert not client.get("/api/continuity/summary").json()


def test_project_record_revisions_and_isolation(client, monkeypatch):
    endpoint = "/api/project-state"
    monkeypatch.setenv("OVI_PROJECT", "atlas")
    def update(revision, **changes):
        return client.post(endpoint, json=dict(revision=revision, project="atlas",
                                                plan={"goal": "Compare samples", **changes}))

    assert not client.get(endpoint).json()["plan"]["recall"]
    assert update(0, status="completed").status_code == 422
    assert update(0, blockers="password is synthetic").status_code == 422
    assert update(0, grant=True).status_code == 422
    for revision, state in enumerate(["planned", "started", "failed", "postponed", "completed"]):
        saved = update(revision, status=state, verified="Compared ink", next_action="Check stock",
                       milestones="A", blockers="Waiting for stock", recall=True)
        assert saved.is_success and saved.json() == client.get(endpoint).json()
        assert update(revision).status_code == 409
    monkeypatch.setenv("OVI_PROJECT", "atlas-v2")
    assert not client.get(endpoint).json()["plan"]["goal"]
    assert update(0).status_code == 409
    monkeypatch.setenv("OVI_PROJECT", "atlas")
    cleared = client.post(endpoint + "/clear", json=dict(revision=5, project="atlas")).json()
    assert not cleared["plan"]["recall"] and not cleared["plan"]["goal"]
    assert update(5).status_code == 409
    monkeypatch.setenv("OVI_GUEST", "1")
    assert client.get(endpoint).status_code == 403
