import json

import pytest
from fastapi.testclient import TestClient

from core.local_app import ollama_client


def send(client, message, cid=None):
    response = client.post("/api/chat/stream", json={"message": message, "conversation_id": cid})
    assert response.status_code == 200
    return [json.loads(line) for line in response.text.splitlines()]


@pytest.fixture
def prompts(monkeypatch):
    seen = []

    async def stream(messages):
        seen.append(json.dumps(messages))
        yield "violet" if "violet" in seen[-1] else "OK"

    async def vector(text):
        return [0., 1.] if "weather" in text else [1., 0.]

    monkeypatch.setattr(ollama_client, "stream_chat", stream)
    monkeypatch.setattr(ollama_client, "get_embeddings", vector)
    return seen


def test_ovi_identity_on_first_turn_and_followup_with_memory(local_store, prompts):
    with TestClient(local_store) as c:
        cid = send(c, "Suggest an ink color")[-1]["conversation_id"]
        send(c, "Remember this: My preferred ink is violet")
        send(c, "Which ink do I prefer?", cid)
        assert len(prompts) == 2
        for prompt in prompts:
            messages = json.loads(prompt)
            assert [m["role"] for m in messages].count("system") == 1
            assert messages[0]["role"] == "system"
            assert "O.V.I." in messages[0]["content"]
            assert "Omnipresent Voice Intelligence" in messages[0]["content"]
        assert "violet" in messages[0]["content"]
        assert all(row["role"] != "system" for row in c.get("/api/chat/history/" + cid).json())


def test_explicit_only_and_context_after_changes(local_store, prompts):
    with TestClient(local_store) as c:
        send(c, "My preferred ink is black")
        assert "error" in send(c, "Remember what I said?")[0]
        assert c.get("/api/memory").json()["items"] == []
        assert send(c, "Remember this: My preferred ink is violet")[-1]["memory"]
        row, = c.get("/api/memory").json()["items"]
        assert row["text"] == "My preferred ink is violet"
        assert row["scope"] == "personal" and row["source"] == "Chat" and row["updated"]
        assert len(c.get("/api/chat/sessions").json()) == 1

    with TestClient(local_store) as c:
        send(c, "weather")
        assert "violet" not in prompts[-1]
        cid = send(c, "What ink do I prefer?")[-1]["conversation_id"]
        assert "violet" in prompts[-1] and "black" not in prompts[-1]
        assert send(c, f"Edit memory #{row['id']}: My preferred ink is green")[-1]["memory"]
        send(c, "What ink do I prefer?", cid)
        assert "green" in prompts[-1] and "violet" not in prompts[-1]
        assert send(c, "Forget this: My preferred ink is green")[-1]["memory"]
        send(c, "What ink do I prefer?", cid)
        assert "green" not in prompts[-1] and "violet" not in prompts[-1]
        send(c, "Which shade did I choose? If unknown reply only UNSPECIFIED.", cid)
        context = json.loads(prompts[-1])
        assert "Never guess" in context[0]["content"]
        assert context[-1]["content"].endswith("reply only UNSPECIFIED.")
        assert "green" not in prompts[-1] and "violet" not in prompts[-1]
        assert c.get("/api/memory").json()["items"] == []
        assert c.get("/api/chat/history/" + cid).json()[1]["content"] == "violet"


def test_project_scope_and_manual_controls(local_store, prompts, monkeypatch):
    with TestClient(local_store) as c:
        assert c.post("/api/memory", json={"scope": "project", "text": "blue"}).status_code == 422
        monkeypatch.setenv("OVI_PROJECT", "alpha")
        personal = c.post("/api/memory", json={"text": "purple"}).json()
        send(c, "Remember project: orange")
        row, _ = c.get("/api/memory").json()["items"]
        assert row["text"] == "orange"
        path = "/api/memory/" + str(row["id"])
        assert c.patch(path, json={"text": "amber"}).json()["scope"] == "project:alpha"
        cid = send(c, "Which color?")[-1]["conversation_id"]
        assert "purple" in prompts[-1] and "amber" in prompts[-1]

        monkeypatch.setenv("OVI_PROJECT", "beta")
        assert c.get("/api/memory").json()["items"] == [personal]
        assert c.delete(path).status_code == 404
        assert c.patch(path, json={"text": "green"}).status_code == 404
        assert not c.get("/api/chat/sessions").json()
        assert not c.get("/api/chat/history/" + cid).json()
        assert c.post("/api/chat/stream", json={"message": "Hi", "conversation_id": cid}).status_code == 404
        send(c, "Which color?")
        assert "purple" in prompts[-1] and "amber" not in prompts[-1]
        monkeypatch.setenv("OVI_PROJECT", "alpha")
        assert c.delete(path).status_code == 200
        assert c.get("/api/memory").json()["items"] == [personal]


def test_list_is_scoped_and_never_sent_to_model(local_store, prompts, monkeypatch):
    with TestClient(local_store) as c:
        monkeypatch.setenv("OVI_PROJECT", "alpha")
        send(c, "Remember project: The sample is orange")
        listing = send(c, "List my memories")[0]["delta"]
        assert all(s in listing for s in ("#1", "Chat", "project:alpha", "orange"))
        monkeypatch.setenv("OVI_PROJECT", "beta")
        assert "orange" not in send(c, "Show memories")[0]["delta"]
        assert not prompts
        assert c.get("/api/chat/sessions").json() == []


def test_sensitive_or_failed_write_never_saved(local_store, prompts, monkeypatch):
    async def unavailable(text):
        return []

    with TestClient(local_store) as c:
        assert "error" in send(c, "Remember this: password is synthetic")[0]
        assert c.post("/api/memory", json={"text": "My API key is synthetic"}).status_code == 422
        monkeypatch.setattr(ollama_client, "get_embeddings", unavailable)
        assert c.post("/api/memory", json={"text": "Violet ink"}).status_code == 503
        assert not c.get("/api/memory").json()["items"]
        assert not prompts
