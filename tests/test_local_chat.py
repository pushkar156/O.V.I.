import asyncio
import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core import local_app
from core.memory import database, short_term


@pytest.fixture
def local_store(tmp_path, monkeypatch):
    engine = create_async_engine("sqlite+aiosqlite:///" + (tmp_path / "test.db").as_posix())
    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(short_term, "AsyncSessionLocal", async_sessionmaker(engine))
    monkeypatch.setattr(local_app.settings, "OLLAMA_URL", "http://127.0.0.1:11434")
    return local_app.create_app()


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
