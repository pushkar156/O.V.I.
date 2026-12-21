import json
import pytest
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


def test_clear_prevents_stale_recall(local_store, monkeypatch):
    seen = []

    async def stream(messages):
        seen.append(json.dumps(messages))
        yield "OK"

    async def embed(text):
        return [1.]

    monkeypatch.setattr(ollama_client, "stream_chat", stream)
    monkeypatch.setattr(explicit, "embed", embed)
    with TestClient(local_store) as c:
        c.post("/api/profile", json=dict(name="Lina", revision=0))
        c.post("/api/memory", json=dict(text="Lina likes mint"))
        result = c.post("/api/chat/stream", json=dict(message="This is Lina"))
        cid = json.loads(result.text.splitlines()[-1])["conversation_id"]
        for revision, name in [(1, "Sam"), (2, "")]:
            assert c.post("/api/profile", json=dict(name=name, revision=revision)).is_success
            c.post("/api/chat/stream", json=dict(message="What is my name?", conversation_id=cid))
            assert "Lina" not in seen[-1]
            assert (name or "unknown") in seen[-1]
        assert "Sam" not in seen[-1]
        assert c.get("/api/memory").json()["items"]
        assert len(c.get("/api/chat/history/" + cid).json()) == 6


def test_isolated_storage_and_guest(local_store, tmp_path, monkeypatch):
    from scripts.start_local import profile_storage
    assert profile_storage(tmp_path, guest=True) is None
    assert len({profile_storage(tmp_path, name) for name in (None, "A", "B")}) == 3
    for bad in ("../owner", "a/b", "C:", "abc."):
        with pytest.raises(ValueError):
            profile_storage(tmp_path, bad)
    monkeypatch.setenv("OVI_GUEST", "1")
    with TestClient(local_store) as c:
        assert c.post("/api/profile", json=dict(name="Test", revision=0)).status_code == 403
        assert c.post("/api/memory", json=dict(text="test")).status_code == 403


def test_profile_survives_embedding_outage_and_long_context(local_store, monkeypatch):
    seen = []

    async def stream(messages):
        seen.append(messages)
        yield "OK"

    async def embed(text):
        return [1.] if text == "I like soup" else []

    monkeypatch.setattr(ollama_client, "stream_chat", stream)
    monkeypatch.setattr(ollama_client, "get_embeddings", embed)
    with TestClient(local_store) as c:
        c.post("/api/profile", json=dict(name="Lina", revision=0))
        assert c.post("/api/memory", json=dict(text="I like soup")).is_success
        result = c.post("/api/chat/stream", json=dict(message="A" * 3000))
        events = [json.loads(line) for line in result.text.splitlines()]
        assert "warning" in events[0]
        cid = events[-1]["conversation_id"]
        monkeypatch.setattr(ollama_client, "model", "alternate-local")
        for question in ["and what is my name", "माझं नाव काय आहे?"]:
            result = c.post("/api/chat/stream", json=dict(message=question, conversation_id=cid))
            assert "warning" not in result.text
            assert "Lina" in seen[-1][0]["content"] and "alternate-local" in seen[-1][0]["content"]
            assert "A" * 3000 not in str(seen[-1])
        assert c.post("/api/memory", json=dict(text="Another memory")).status_code == 503


def test_profile_failure_stops_generation(local_store, monkeypatch):
    async def unavailable(db):
        raise ValueError("corrupt profile")

    from core.personality import profile
    monkeypatch.setattr(profile, "read", unavailable)
    with TestClient(local_store) as c:
        assert c.get("/api/profile").status_code == 503
        response = c.post("/api/chat/stream", json={"message": "Who am I?"})
        assert "profile unavailable" in json.loads(response.text)["error"]
        assert not c.get("/api/chat/sessions").json()


def test_two_profiles_and_guest_do_not_share_titles_or_context(local_store, tmp_path, monkeypatch):
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from core.memory import database, short_term
    from scripts.start_local import profile_storage

    async def stream(messages):
        yield "Synthetic reply"

    async def embed(text):
        return [1.]

    monkeypatch.setattr(ollama_client, "stream_chat", stream)
    monkeypatch.setattr(explicit, "embed", embed)
    prior_id = None
    for slot, name in [("a", "Lina"), ("b", "Theo"), (None, ""), ("a", "Lina")]:
        guest = slot is None
        monkeypatch.setenv("OVI_GUEST", "1" if guest else "0")
        storage = profile_storage(tmp_path, slot, guest) or tmp_path / "guest"
        storage.mkdir(parents=True, exist_ok=True)
        engine = create_async_engine("sqlite+aiosqlite:///" + (storage / "chat.db").as_posix())
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        monkeypatch.setattr(database, "engine", engine)
        monkeypatch.setattr(database, "AsyncSessionLocal", sessions)
        monkeypatch.setattr(short_term, "AsyncSessionLocal", sessions)
        with TestClient(local_store) as c:
            profile = c.get("/api/profile").json()
            titles = c.get("/api/chat/sessions").json()
            facts = c.get("/api/memory").json()["items"]
            if prior_id and slot == "a":
                assert profile["name"] == name and titles[0]["id"] == prior_id
                assert facts[0]["text"] == "Test for Lina"
                return
            assert not profile["name"] and not titles and not facts
            if prior_id:
                assert not c.get("/api/chat/history/" + prior_id).json()
            if not guest:
                assert c.post("/api/profile", json=dict(name=name, revision=0)).is_success
                assert c.post("/api/memory", json=dict(text="Test for " + name)).is_success
                turn = c.post("/api/chat/stream", json=dict(message="Title for " + name))
                cid = json.loads(turn.text.splitlines()[-1])["conversation_id"]
                prior_id = prior_id or cid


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
