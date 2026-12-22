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


def test_resume_across_projects_after_restart(local_store, monkeypatch):
    from datetime import date, datetime, time, timedelta, timezone

    async def fake(messages):
        yield "Assistant guesses never count as a decision."

    monkeypatch.setattr(explicit.ollama_client, "stream_chat", fake)
    yesterday = datetime.combine(date.today() - timedelta(days=1), time(12)).astimezone(timezone.utc)
    with TestClient(local_store) as api:
        for name, choice, task in [("one", "chalk", "delivery"), ("one-b", "ink", "shipping")]:
            monkeypatch.setenv("OVI_PROJECT", name)
            cid = send(api, f"We decided on {choice}. We postponed {task}.")[-1]["conversation_id"]
            allow(api, cid)
            if name == "one":
                first = cid
    with sqlite3.connect(database.engine.url.database) as db:
        db.execute("UPDATE messages SET timestamp=?", (yesterday.replace(tzinfo=None).isoformat(" "),))
    monkeypatch.setenv("OVI_PROJECT", "one")

    async def forbidden(messages):
        raise AssertionError("Resume called the model")
        yield

    monkeypatch.setattr(explicit.ollama_client, "stream_chat", forbidden)
    with TestClient(local_store) as api:
        for question in ["What did we decide yesterday?", "काल आपण काय ठरवलं?", "Where did we stop?", "Continue from there."]:
            reply, done = send(api, question)
            assert done["transient"] and first[:8] in reply["delta"]
            assert "chalk" in reply["delta"] and "ink" not in reply["delta"] and "shipping" not in reply["delta"]
        assert "Postponed · delivery" in reply["delta"] and "No action taken" in reply["delta"]
        assert "Which date" in send(api, "What did we decide last Friday?")[0]["delta"]
        allow(api, first, False)
        assert "No evidence" in send(api, "Continue from there.")[0]["delta"]
        assert "No decision" in send(api, "What did we decide yesterday?")[0]["delta"]
        assert len(api.get("/api/chat/history/" + first).json()) == 2


def test_project_plan_resume_is_independent_and_opt_in(client):
    record = dict(goal="Select paper", status="postponed", next_action="Compare weights")
    for i, enabled in enumerate([False, True, False]):
        response = client.post("/api/project-state", json=dict(project="", revision=i, plan=dict(**record, recall=enabled)))
        assert response.is_success
        reply = send(client, "Continue from there.")[0]["delta"]
        assert ("Compare weights" in reply) == enabled
        if enabled:
            assert "revision 2" in reply and "No action taken" in reply
    assert not client.get("/api/chat/sessions").json()
