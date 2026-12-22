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


def test_expiry_export_and_stale_delete(client):
    first = client.post("/api/memory", json={"text": "My preferred ink is amber"}).json()
    versions = {"versions": {first["id"]: first["updated"]}}
    url = "/api/memory-controls/"
    export = client.post(url + "export", json=versions).json()
    assert export["memories"] == [first] and "vector" not in str(export)
    cid = turn(client, "Which ink?")[-1]["conversation_id"]
    change = dict(expected=first["updated"], pinned=True, expires="2020-01-01T00:00:00Z")
    updated = client.post(url + "change/1", json=change).json()
    assert updated["pinned"] and updated["expires"]
    assert not turn(client, "Which ink?", cid)[-1]["used"]
    assert client.post(url + "delete", json=versions).status_code == 409
    change.update(expected=updated["updated"], expires=None)
    assert client.post(url + "change/1", json=change).is_success
    assert turn(client, "Which ink?")[-1]["used"]


def test_interrupted_bulk_write_and_rebuild(local_store, monkeypatch):
    async def embed(text):
        return [1.]

    monkeypatch.setattr(explicit, "embed", embed)
    with TestClient(local_store, raise_server_exceptions=False) as api:
        rows = [api.post("/api/memory", json={"text": name}).json() for name in ["alpha", "beta"]]
        target = {"versions": {r["id"]: r["updated"] for r in rows}}
        with sqlite3.connect(database.engine.url.database) as db:
            db.execute("CREATE TRIGGER interrupt BEFORE DELETE ON saved_facts WHEN OLD.id=2 "
                       "BEGIN SELECT RAISE(ABORT, 'synthetic'); END")
        assert api.post("/api/memory-controls/delete", json=target).status_code == 500

    with TestClient(local_store) as api:
        assert len(api.get("/api/memory").json()["items"]) == 2
        with sqlite3.connect(database.engine.url.database) as db:
            db.execute("DROP TRIGGER interrupt")
        assert api.post("/api/memory-controls/delete", json=target).is_success
        assert api.post("/api/memory-controls/rebuild").json()["rebuilt"] == 0
        assert not api.get("/api/memory").json()["items"]


def test_edited_proposal_and_private_mode(client, monkeypatch):
    seen = []

    async def capture(messages):
        seen.append(str(messages))
        yield "OK"

    monkeypatch.setattr(explicit.ollama_client, "stream_chat", capture)
    event = turn(client, "I usually use short replies.")[-1]
    offer = event["suggestion"]
    assert client.post("/api/learning/approve", json={**offer, "text": "I prefer detailed replies"}).is_success
    turn(client, "What replies do I prefer?", event["conversation_id"])
    assert "short replies" not in seen[-1] and "detailed replies" in seen[-1]
    for message in ["My PIN is 1234", "My OTP is 123456", "client_secret = synthetic"]:
        assert "error" in turn(client, message)[0]
    monkeypatch.setenv("OVI_GUEST", "1")
    private = turn(client, "I prefer brief replies.")[-1]
    assert not private["suggestion"] and not private["used"] and "detailed replies" not in seen[-1]
    assert client.post("/api/learning/approve", json=offer).status_code == 409
    assert client.post("/api/memory-controls/export", json={"versions": {1: "unknown"}}).status_code == 403
