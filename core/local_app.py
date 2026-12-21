"""Local desktop API. Import no voice, tool, agent or telemetry services."""
import asyncio
import json
from contextlib import aclosing, asynccontextmanager
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core.memory.database import init_db, close_db
from core.memory.short_term import memory_manager
from core.config import settings
from core.llm.ollama_client import ollama_client


class Turn(BaseModel):
    message: str = Field(min_length=1, max_length=32000)
    conversation_id: str | None = Field(default=None, max_length=64)


@asynccontextmanager
async def lifespan(app):
    await init_db()
    try:
        yield
    finally:
        await close_db()


def event(**fields):
    return json.dumps(fields, ensure_ascii=False) + "\n"


async def generate(turn):
    cid = turn.conversation_id or str(uuid4())
    try:
        history = await memory_manager.get_history(cid)
    except Exception:
        yield event(error="Could not load history. Check local storage.")
        return
    messages = [*history, {"role": "user", "content": turn.message}]
    chunks = []
    try:
        async with asyncio.timeout(120), aclosing(ollama_client.stream_chat(messages)) as stream:
            async for part in stream:
                chunks.append(part)
                yield event(delta=part)
    except TimeoutError:
        yield event(error="Local generation timed out. Try a shorter message.")
        return
    except Exception:
        yield event(error="Local model unavailable. Check Ollama and the selected model.")
        return
    answer = "".join(chunks)
    if not answer.strip():
        yield event(error="The local model returned no text. Please retry.")
        return
    try:
        await memory_manager.save_turn(cid, turn.message, answer)
    except Exception:
        yield event(error="Reply received but not saved. Check local storage.")
        return
    yield event(done=True, conversation_id=cid)


def create_app():
    url = urlsplit(settings.OLLAMA_URL)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port:
        raise RuntimeError("Local desktop requires a loopback Ollama server")
    app = FastAPI(lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"],
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type"])

    @app.get("/health")
    async def health():
        return {"model": settings.DEFAULT_MODEL}

    @app.get("/api/chat/sessions")
    async def sessions():
        return await memory_manager.get_conversations()

    @app.get("/api/chat/history/{cid}")
    async def history(cid: str):
        return await memory_manager.get_history(cid, limit=None)

    @app.post("/api/chat/stream")
    async def chat(turn: Turn):
        if not turn.message.strip():
            raise HTTPException(422, "Enter a message")
        return StreamingResponse(generate(turn), media_type="application/x-ndjson")

    return app
