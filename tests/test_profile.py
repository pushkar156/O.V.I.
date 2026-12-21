import json
from fastapi.testclient import TestClient

from core.memory import explicit
from core.llm.ollama_client import ollama_client


def test_model_receives_confirmed_person_and_history(local_store, monkeypatch):
    requests = []

    async def stream(messages):
        requests.append(messages)
        yield "A model-generated reply"

    monkeypatch.setattr(ollama_client, "stream_chat", stream)
    with TestClient(local_store) as c:
        def turn(question, cid=None):
            result = c.post("/api/chat/stream", json={"message": question, "conversation_id": cid})
            return json.loads(result.text.splitlines()[-1])["conversation_id"]

        turn("Who am I?")
        assert "unknown" in requests[-1][0]["content"]
        c.post("/api/profile", json={"name": "Lina", "revision": 0})
        cid = turn("hello OVI")
        turn("and what is my name", cid)
        turn("Write a welcome note addressed to me")
        assert len(requests) == 4
        assert requests[2][1]["content"] == "hello OVI"
        for request in requests[1:]:
            system = request[0]["content"]
            assert "Lina" in system and "Omnipresent Voice Intelligence" in system
            assert ollama_client.model in system
            assert "cannot use the microphone" in system
        assert all("Lina" not in r["content"] for r in c.get("/api/chat/history/" + cid).json())


def test_style_does_not_change_after_temporary_request(local_store, monkeypatch):
    seen = []

    async def stream(messages):
        seen.append(messages)
        yield "OK"

    monkeypatch.setattr(ollama_client, "stream_chat", stream)
    with TestClient(local_store) as c:
        preferences = dict(name="मीरा", language="Marathi + English", length="Detailed",
                           tone="Formal", level="Technical", revision=0)
        assert c.post("/api/profile", json=dict(preferences, language="invalid")).status_code == 422
        assert c.post("/api/profile", json=preferences).status_code == 200
        for message in ("Call me May for this turn only. Reply in English.", "माझं नाव काय आहे?"):
            c.post("/api/chat/stream", json=dict(message=message))
        for request in seen:
            system = request[0]["content"]
            assert all(t in system for t in ("मीरा", "Marathi", "English", "Formal", "Technical", "Detailed"))
            assert "May" not in system
    with TestClient(local_store) as c:
        assert c.get("/api/profile").json() == dict(preferences, revision=1)


def test_local_setup_and_restart(local_store):
    with TestClient(local_store) as c:
        assert c.get("/api/profile").json()["revision"] == 0
        for invalid in ("123", "API key", "Name\nrole", "A" * 65):
            assert c.post("/api/profile", json=dict(name=invalid, revision=0)).status_code == 422
        assert c.post("/api/profile", json=dict(name="  मीरा  ", revision=0)).json()["name"] == "मीरा"
        assert c.post("/api/profile", json=dict(name="Ada", revision=0)).status_code == 409
    with TestClient(local_store) as c:
        assert c.get("/api/profile").json()["name"] == "मीरा"


def test_conflict_preserves_memory(local_store, monkeypatch):
    async def embed(text):
        return [1.]
    monkeypatch.setattr(explicit, "embed", embed)
    with TestClient(local_store) as c:
        c.post("/api/memory", json={"text": "My name is Lina"})
        update = dict(name="Ada", revision=0)
        assert c.post("/api/profile", json=update).status_code == 409
        assert c.post("/api/profile", json=dict(**update, confirm_conflict=True)).status_code == 200
        assert c.get("/api/memory").json()["items"][0]["text"] == "My name is Lina"
