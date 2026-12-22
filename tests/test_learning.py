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


def test_consent_skip_edit_pause_and_guest(client, monkeypatch):
    proposal = turn(client, "I prefer green tea.")[-1]["suggestion"]
    assert proposal["label"] == "personal"
    assert not client.get("/api/memory").json()["items"]
    assert not turn(client, "I prefer green tea!")[-1]["suggestion"]
    assert not turn(client, "Today I prefer tea")[-1]["suggestion"]
    assert "error" in turn(client, "I prefer password: test")[0]
    approved = client.post("/api/learning/approve", json={**proposal, "text": "I prefer mint tea"}).json()
    assert approved["reference"] == proposal["message_id"] and approved["source"] == "Suggestion"
    monkeypatch.setenv("OVI_PROJECT", "one")
    scoped = turn(client, "For this project, I prefer tabs")[-1]["suggestion"]
    assert scoped["label"] == "project:one"
    monkeypatch.setenv("OVI_PROJECT", "two")
    assert client.post("/api/learning/approve", json=scoped).status_code == 409
    assert turn(client, "मला चहा आवडतो")[-1]["suggestion"]
    client.post("/api/learning", json={"paused": True})
    assert not turn(client, "I prefer black tea")[-1]["suggestion"]
    assert turn(client, "Remember this: Mint is green")[-1]["memory"]
    monkeypatch.setenv("OVI_GUEST", "1")
    assert not client.get("/api/memory").json()["items"]
    assert client.delete("/api/memory/1").status_code == 403
    assert client.post("/api/learning", json={"paused": False}).status_code == 403


def test_rank_with_distractors_and_no_embeddings(client, monkeypatch):
    monkeypatch.setenv("OVI_PROJECT", "demo")
    def save(text):
        return client.post("/api/memory", json=dict(text=text, scope="project")).json()["id"]

    target = save("My preferred notebook color is violet")
    for i in range(35):
        save(f"Item {i} in archive")
    monkeypatch.setenv("OVI_PROJECT", "demo-copy")
    other = save("My notebook color is orange")

    async def offline(_):
        raise ConnectionError()

    monkeypatch.setattr(explicit.ollama_client, "get_embeddings", offline)
    assert turn(client, "Which notebook?")[-1]["used"][0]["id"] == other
    monkeypatch.setenv("OVI_PROJECT", "demo")
    for question in ["Which shade for my journal?", "माझ्या वहीचा रंग कोणता आहे?", f"Memory #{target}"]:
        events = turn(client, question)
        assert "warning" in events[0]
        hit, = events[-1]["used"]
        assert hit["id"] == target and hit["reason"] and "text" not in hit
    assert not turn(client, f"Memory #{other}")[-1]["used"]


def test_recall_budget_and_freshness(client):
    for i in range(6):
        client.post("/api/memory", json={"text": "archive " + str(i) + "x" * 400})
    used = turn(client, "archive")[-1]["used"]
    assert [hit["id"] for hit in used] == [6, 5]


def test_correct_forget_and_transcript_are_separate(client, monkeypatch):
    seen = []

    async def stream(messages):
        seen.append(str(messages))
        yield "OK"

    monkeypatch.setattr(explicit.ollama_client, "stream_chat", stream)
    cid = turn(client, "Discuss the telescope")[-1]["conversation_id"]
    offer = turn(client, "My preferred notebook color is violet", cid)[-1]["suggestion"]
    row = client.post("/api/learning/approve", json=offer).json()
    assert client.post("/api/learning/approve", json=offer).json()["id"] == row["id"]
    path = "/api/memory/" + str(row["id"])
    change = dict(text="My preferred notebook color is amber", expected=row["updated"])
    assert client.post("/api/memory", json=change).status_code == 409
    assert client.patch(path, json=change).is_success
    assert client.patch(path, json=change).status_code == 409
    turn(client, "Notebook color?", cid)
    assert "amber" in seen[-1] and "violet" not in seen[-1] and "telescope" in seen[-1]
    turn(client, "For this reply only use teal", cid)
    turn(client, "Notebook color?", cid)
    assert "teal" not in seen[-1]
    assert "error" in turn(client, "Forget that", cid)[0]
    assert client.delete(path).is_success
    turn(client, "Notebook color?", cid)
    assert all(c not in seen[-1] for c in ("violet", "amber", "teal"))
    assert "telescope" in seen[-1]
    assert "violet" in client.get("/api/chat/history/" + cid).text
    assert client.post("/api/memory", json=dict(text="Test fact")).is_success
    assert client.delete("/api/chat/history/" + cid).is_success
    assert not client.get("/api/chat/history/" + cid).json()
    assert client.get("/api/memory").json()["items"]
