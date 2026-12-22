import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from core import local_app
from core.memory import short_term


def test_desktop_identity_and_history(local_store):
    with TestClient(local_store) as client:
        cid = None
        for text, expected in [
            ("hello OVI", "I’m OVI"),
            ("can you tell me ur names fullform", "Omnipresent Voice Intelligence"),
            ("What does O.V.I. stand for?", "Omnipresent Voice Intelligence"),
        ]:
            response = client.post("/api/chat/stream", json={"message": text, "conversation_id": cid})
            answer, done = map(json.loads, response.text.splitlines())
            assert expected in answer["delta"]
            cid = done["conversation_id"]
        assert len(client.get("/api/chat/history/" + cid).json()) == 6
        assert local_app.identity_reply("What is the full form of CPU?") is None
        assert local_app.identity_reply("hello OVI, help me with my notes") is None


def test_rollback_and_recovery_after_real_sqlite_write_failure(local_store, monkeypatch):
    from sqlalchemy import event
    from core.memory import database

    async def stream(messages):
        yield "Synthetic"

    def fail_write(conn, cursor, statement, parameters, context, many):
        if statement.startswith("INSERT INTO messages"):
            raise OSError("synthetic write failure")

    monkeypatch.setattr(local_app.ollama_client, "stream_chat", stream)
    with TestClient(local_store) as c:
        engine = database.engine.sync_engine
        event.listen(engine, "before_cursor_execute", fail_write)
        try:
            response = c.post("/api/chat/stream", json={"message": "test"})
            assert "not saved" in json.loads(response.text.splitlines()[-1])["error"]
            assert c.get("/api/chat/sessions").json() == []
        finally:
            event.remove(engine, "before_cursor_execute", fail_write)
        response = c.post("/api/chat/stream", json={"message": "retry"})
        assert json.loads(response.text.splitlines()[-1])["done"]


@pytest.mark.asyncio
async def test_edit_during_generation_invalidates_turn(local_store, monkeypatch):
    from core.memory import explicit

    async def embed(text):
        return [1.]

    async def stream(messages):
        yield "first"
        await explicit.edit(1, explicit.Entry(text="updated"))
        yield "last"

    monkeypatch.setattr(explicit, "embed", embed)
    monkeypatch.setattr(local_app.ollama_client, "stream_chat", stream)
    async with local_app.lifespan(local_store):
        await explicit.add(explicit.Entry(text="initial"))
        events = [json.loads(item) async for item in local_app.generate(local_app.Turn(message="test"))]
        assert "changed" in events[-1]["error"]
        assert not any(item.get("delta") == "last" for item in events)
        assert not await short_term.memory_manager.get_conversations()


def test_stream_and_restart(local_store, monkeypatch):
    async def fake(messages):
        assert messages[-1]["content"] == "Synthetic"
        yield "O"
        yield "K"

    monkeypatch.setattr(local_app.ollama_client, "stream_chat", fake)
    with TestClient(local_store) as client:
        response = client.post("/api/chat/stream", json={"message": "Synthetic"})
        first, second, end = map(json.loads, response.text.splitlines())
        assert first["delta"] + second["delta"] == "OK"
        cid = end["conversation_id"]
    with TestClient(local_store) as client:
        assert client.get("/api/chat/sessions").json()[0]["id"] == cid
        assert client.get("/api/chat/history/" + cid).json() == [
            {"role": "user", "content": "Synthetic"},
            {"role": "assistant", "content": "OK"},
        ]


@pytest.mark.asyncio
async def test_cancel_closes_stream_without_partial_turn(local_store, monkeypatch):
    closed = asyncio.Event()

    async def slow(messages):
        try:
            yield "partial"
            await asyncio.sleep(30)
        finally:
            closed.set()

    monkeypatch.setattr(local_app.ollama_client, "stream_chat", slow)
    async with local_app.lifespan(local_store):
        stream = local_app.generate(local_app.Turn(message="test"))
        assert "partial" in await anext(stream)
        task = asyncio.create_task(anext(stream))
        await asyncio.sleep(0)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert closed.is_set()
        assert await short_term.memory_manager.get_conversations() == []


@pytest.mark.parametrize("failure, expected", [
    (ConnectionError(), "unavailable"), (TimeoutError(), "timed out"),
])
def test_failed_stream(local_store, monkeypatch, failure, expected):
    async def broken(messages):
        yield "partial"
        raise failure

    monkeypatch.setattr(local_app.ollama_client, "stream_chat", broken)
    with TestClient(local_store) as client:
        result = client.post("/api/chat/stream", json={"message": "Synthetic"})
        assert expected in json.loads(result.text.splitlines()[-1])["error"]
        assert client.get("/api/chat/sessions").json() == []
