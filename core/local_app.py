"""Local desktop API. Import no voice, tool, agent or telemetry services."""
import asyncio
import json
import os
import re
from contextlib import aclosing, asynccontextmanager
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core.memory import explicit, learning, controls
from core.memory.database import init_db, close_db
from core.memory.short_term import memory_manager
from core.config import settings
from core.llm.ollama_client import ollama_client
from core.personality.persona import PERSONA
from core.personality import profile
from core.personality.context import messages_for


class Turn(BaseModel):
    message: str = Field(min_length=1, max_length=32000)
    conversation_id: str | None = Field(default=None, max_length=64)


@asynccontextmanager
async def lifespan(app):
    await init_db()
    try:
        await explicit.backfill()
        yield
    finally:
        await close_db()


def event(**fields):
    return json.dumps(fields, ensure_ascii=False) + "\n"


def identity_reply(text: str) -> str | None:
    """Answer standalone English introductions from the product definition."""
    normalized = text.lower().replace("o.v.i.", "ovi").replace("o.v.i", "ovi")
    words = " ".join(re.findall(r"\w+", normalized.replace("’", "").replace("'", "")))
    if re.fullmatch(r"(?:hi|hello|hey) ovi", words):
        return "Hello! I’m OVI. How can I help?"
    if re.fullmatch(
        r"(?:(?:can|could|would) (?:you|u) )?(?:please )?(?:tell me )?"
        r"(?:(?:what is|whats) )?(?:the )?"
        r"(?:(?:your|ur) (?:(?:names? )?full ?form|full ?name|name)|"
        r"ovis? full ?form|full ?form of ovi|what does ovi stand for|who are you)(?: please)?",
        words,
    ):
        return f"I’m {PERSONA['name']} — {PERSONA['full_name']}."
    return None


async def generate(turn):
    cid = turn.conversation_id or str(uuid4())
    try:
        notice = await explicit.command(turn.message)
        if notice:
            yield event(delta=notice)
            yield event(done=True, memory=True)
            return
        if explicit.SECRET.search(turn.message):
            yield event(error="Remove sensitive credentials before sending.")
            return
        reply = identity_reply(turn.message)
        name_query = re.search(r"\bmy (?:preferred )?name\b|\bcall me\b|\bwho am i\b|माझं नाव|माझे नाव|मला काय म्हण", turn.message, re.I)
        since, matches, degraded = await explicit.context(turn.message, skip_lookup=bool(reply or name_query))
        active = await profile.current()
        revision = active.pop("revision")
        prefs = profile.Preferences(**active)
        if degraded:
            yield event(warning="Semantic search unavailable. Using memory numbers and keywords.")
        if prefs.name and reply and reply.startswith("Hello"):
            reply = None
        if revision:
            matches = [match for match in matches if not explicit.name_fact(match["text"])]
        facts = [match["text"] for match in matches]
        dependencies = {m["id"] for m in matches}
        history = await memory_manager.get_history(cid, source=explicit.source(), since=since,
                                                   dependencies=dependencies)
        if await explicit.current_boundary() != since:
            yield event(error="Profile or memory changed. Retry this message.")
            return
    except HTTPException as exc:
        yield event(error=exc.detail)
        return
    except Exception:
        yield event(error="Could not access history or memory. Check local storage.")
        return
    messages = messages_for(profile=prefs, model=ollama_client.model, history=history,
                            facts=facts, question=turn.message)
    chunks = []
    try:
        if reply:
            chunks.append(reply)
            yield event(delta=reply)
        else:
            async with asyncio.timeout(120), aclosing(ollama_client.stream_chat(messages)) as stream:
                async for part in stream:
                    if dependencies and await explicit.current_boundary() != since:
                        yield event(error="Memory changed during generation. Retry this message.")
                        return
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
        user_id = await memory_manager.save_turn(cid, turn.message, answer, source=explicit.source(),
                                                 since=since, facts=dependencies)
        if not user_id:
            yield event(error="Memory changed during generation. Retry this message.")
            return
    except Exception:
        yield event(error="Reply received but not saved. Check local storage.")
        return
    try:
        offer = await learning.suggest(turn.message, user_id)
    except Exception:
        offer = None  # A suggestion failure must never undo a saved conversation.
    used = [dict(id=m["id"], scope=m["scope"], reason=m["reason"]) for m in matches]
    yield event(done=True, conversation_id=cid, suggestion=offer, used=used)


def create_app():
    url = urlsplit(settings.OLLAMA_URL)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port:
        raise RuntimeError("Local desktop requires a loopback Ollama server")
    app = FastAPI(lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:" + str(int(os.getenv("OVI_WEB_PORT", "3000")))],
                       allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Content-Type"])

    app.include_router(explicit.router)
    app.include_router(learning.router)
    app.include_router(controls.router)
    app.include_router(profile.router)

    @app.get("/health")
    async def health():
        return {"model": settings.DEFAULT_MODEL}

    @app.get("/api/chat/sessions")
    async def sessions():
        return await memory_manager.get_conversations(source=explicit.source())

    @app.get("/api/chat/history/{cid}")
    async def history(cid: str):
        return await memory_manager.get_history(cid, limit=None, source=explicit.source())

    @app.delete("/api/chat/history/{cid}")
    async def delete_transcript(cid: str):
        from sqlalchemy import select, delete, text
        from core.memory import database
        from core.memory.schema import Conversation, Message, TurnUse
        async with database.AsyncSessionLocal.begin() as db:
            await db.execute(text("BEGIN IMMEDIATE"))
            row = await db.get(Conversation, cid)
            if not row or row.device_source != explicit.source():
                raise HTTPException(404, "Conversation not found")
            ids = select(Message.id).where(Message.conversation_id == cid)
            await db.execute(delete(TurnUse).where(TurnUse.message_id.in_(ids)))
            await db.delete(row)
            await explicit.invalidate(db, explicit.source() if explicit.project() else "personal")
        return {"deleted": True}

    @app.post("/api/chat/stream")
    async def chat(turn: Turn):
        if turn.conversation_id and not await memory_manager.get_history(
                turn.conversation_id, limit=1, source=explicit.source()):
            raise HTTPException(404, "Conversation not found")
        if not turn.message.strip():
            raise HTTPException(422, "Enter a message")
        return StreamingResponse(generate(turn), media_type="application/x-ndjson")

    return app
