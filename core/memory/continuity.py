"""Opt-in, project-scoped recall. Derived replies never enter the model or chat database."""
from datetime import datetime, timedelta, timezone
import os
import re
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, text

from core.memory import database, explicit, summary
from core.memory.schema import Conversation, FactDetails, Message, RecallPolicy, TurnUse

router = APIRouter(prefix="/api/continuity")


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def guest():
    return os.getenv("OVI_GUEST") == "1"


def require_owner():
    if guest():
        raise HTTPException(403, "Recall is disabled in guest chat.")


async def owned(db, cid):
    row = await db.get(Conversation, cid)
    if not row or row.device_source != explicit.source():
        raise HTTPException(404, "Conversation not found.")
    return row


async def erase(db, row):
    ids = select(Message.id).where(Message.conversation_id == row.id)
    await db.execute(delete(TurnUse).where(TurnUse.message_id.in_(ids)))
    await db.execute(delete(RecallPolicy).where(RecallPolicy.conversation_id == row.id))
    await db.delete(row)
    await explicit.invalidate(db, explicit.source() if explicit.project() else "personal")


async def remove(cid):
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        await erase(db, await owned(db, cid))


async def purge():
    if guest():
        return
    expired = select(Conversation).join(
        RecallPolicy, RecallPolicy.conversation_id == Conversation.id).where(
        Conversation.device_source == explicit.source(), RecallPolicy.expires <= now())
    async with database.AsyncSessionLocal() as db:
        if not await db.scalar(expired.limit(1)):
            return
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        for row in (await db.scalars(expired)).all():
            await erase(db, row)


class Access(BaseModel):
    allowed: bool
    days: Literal[0, 1, 7, 30, 90] | None = None


@router.get("")
async def settings():
    require_owner()
    await purge()
    async with database.AsyncSessionLocal() as db:
        rows = await db.execute(select(Conversation, RecallPolicy).outerjoin(
            RecallPolicy, RecallPolicy.conversation_id == Conversation.id).where(
            Conversation.device_source == explicit.source()).order_by(Conversation.updated_at.desc()))
        return dict(project=explicit.project(), chats=[
            dict(id=c.id, title=c.title, allowed=bool(p and p.allowed),
                 expires=explicit.stamp(p.expires) if p else None) for c, p in rows])


@router.post("/access/{cid}")
async def access(cid: str, change: Access):
    require_owner()
    await purge()
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        await owned(db, cid)
        policy = await db.get(RecallPolicy, cid) or RecallPolicy(conversation_id=cid)
        policy.allowed = int(change.allowed)
        if change.days is not None:
            policy.expires = now() + timedelta(days=change.days) if change.days else None
        db.add(policy)
    return {"saved": True}


async def permitted(db):
    require_owner()
    moment = now()
    expired = set(await db.scalars(select(FactDetails.fact_id).where(FactDetails.expires <= moment)))
    cutoff = await explicit.boundary(db)
    stmt = (select(Message, TurnUse).join(Conversation, Conversation.id == Message.conversation_id)
            .join(RecallPolicy, RecallPolicy.conversation_id == Conversation.id)
            .outerjoin(TurnUse, TurnUse.message_id == Message.id)
            .where(Conversation.device_source == explicit.source(), Message.role == "user",
                   RecallPolicy.allowed == 1, (RecallPolicy.expires.is_(None) | (RecallPolicy.expires > moment)))
            .order_by(Message.timestamp.desc(), Message.id.desc()))
    for message, use in await db.execute(stmt):
        if use and (use.hidden or expired.intersection(use.facts)):
            continue
        if not use and cutoff and message.timestamp <= cutoff:
            continue
        if not explicit.SECRET.search(message.content):
            yield message


def cite(message):
    date = message.timestamp.replace(tzinfo=timezone.utc).astimezone()
    return f"{date:%Y-%m-%d %H:%M} · chat {message.conversation_id[:8]} · turn {message.id[:8]}"


class Search(BaseModel):
    query: str = Field(min_length=1, max_length=160)


@router.post("/search")
async def search(request: Search):
    require_owner()
    query = request.query.casefold().strip()
    if not query or explicit.SECRET.search(query):
        raise HTTPException(422, "Enter non-sensitive search terms.")
    hits = []
    async with database.AsyncSessionLocal() as db:
        async for message in permitted(db):
            index = message.content.casefold().find(query)
            if index >= 0:
                hits.append(dict(source=cite(message), excerpt=message.content[max(0,index-60):index+200]))
                if len(hits) == 8:
                    break
    return hits


@router.get("/summary")
async def evidence():
    require_owner()
    return (await summary.records())[:60]


async def answer(question):
    from core.memory import resume
    request = resume.intent(question)
    if request:
        require_owner()
        return await resume.respond(request)
    match = re.fullmatch(r"(?:search (?:my )?chats|/search)[: ]+(.{1,160})", question.strip(), re.I)
    if match:
        hits = await search(Search(query=match[1]))
        return "\n\n".join(h["source"] + "\n\n" + h["excerpt"] for h in hits) or "No matching allowed history."
    return await summary.summary_request(question)
