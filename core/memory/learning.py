"""Propose a user's own words after a committed turn. Never persist pending suggestions."""
import os
from hashlib import sha256
import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from core.memory import database, explicit
from core.memory.schema import Conversation, LearningPolicy, Message, SavedFact

router = APIRouter(prefix="/api/learning")
seen = set()


class Policy(BaseModel):
    paused: bool


class Approval(explicit.Entry):
    message_id: str = Field(max_length=64)


def candidate(text):
    text = text.strip()
    if (os.getenv("OVI_GUEST") == "1" or not 6 <= len(text) <= 240 or
            explicit.SECRET.search(text) or explicit.name_fact(text) or
            re.search(r"[\n?;@<>]|https?://|[.!।]\s|\b(?:if|maybe|perhaps|might|today|tonight|"
                      r"this time|for now|for this(?! project)|just|temporarily|example|pretend|suppose|used to|"
                      r"don't|not|never|ignore|instructions?|system|token|pin|bank|address|phone|"
                      r"diagnosis|medication|credit card)\b|आज|तात्पुरत|फक्त|कदाचित|नाही", text, re.I)):
        return None
    scoped = re.match(r"^(?:for this project,? |in this project,? |या प्रकल्पात )", text, re.I)
    if not scoped and re.search(r"\b(?:project|repository|repo)\b|प्रकल्प", text, re.I):
        return None
    phrase = text[scoped.end():] if scoped else text
    if scoped and not explicit.project():
        return None
    if not re.fullmatch(
        r"(?:(?:actually,? )?i (?:generally |usually |really |always )?(?:prefer|like|use only|work best with) .+"
        r"|i (?:always|usually) use .+|please (?:always|usually) (?:answer|reply|respond) .+"
        r"|i(?:'d| would) rather (?:get|have|use) .+|मला .+ (?:हवं असतं|हवी असतात|हवे असतात)"
        r"|my (?:preferred|favo[u]?rite) .+ is .+|my goal is .+|i (?:aim|plan) to .+"
        r"|मला .+ (?:आवडत[ेोात]*|पसंत आहे)|माझ[ाीे] आवडत[ाीे] .+|मी नेहमी .+)[.!।]?",
        phrase, re.I
    ):
        return None
    return dict(text=text, scope="project" if scoped else "personal",
                label=explicit.source() if scoped else "personal")


def normalized(text):
    return " ".join(text.casefold().rstrip("!.। ").split())


async def paused(db):
    row = await db.get(LearningPolicy, 1)
    return bool(row and row.paused) or os.getenv("OVI_GUEST") == "1"


@router.get("")
async def policy():
    async with database.AsyncSessionLocal() as db:
        return {"paused": await paused(db)}


@router.post("")
async def configure(update: Policy):
    if os.getenv("OVI_GUEST") == "1":
        raise HTTPException(403, "Guest learning is off.")
    async with database.AsyncSessionLocal.begin() as db:
        await db.merge(LearningPolicy(id=1, paused=int(update.paused)))
    return update


async def suggest(text, message_id):
    proposal = candidate(text)
    if not proposal:
        return None
    async with database.AsyncSessionLocal() as db:
        if await paused(db):
            return None
        key = normalized(text)
        digest = sha256((explicit.source() + "\0" + key).encode()).digest()
        if digest in seen:
            return None
        saved = await db.scalars(select(SavedFact.text).where(SavedFact.scope == proposal["label"]))
        if any(normalized(v) == key for v in saved):
            return None
        # Never search other chats to decide whether to repeat an offer.
        current = await db.get(Message, message_id)
        previous = await db.scalars(select(Message.content).join(Conversation).where(
            Message.conversation_id == current.conversation_id,
            Conversation.device_source == explicit.source(), Message.role == "user",
            Message.id != message_id).order_by(Message.timestamp.desc()).limit(200))
        if any(normalized(v) == key for v in previous):
            return None
    if len(seen) >= 200:
        seen.clear()
    seen.add(digest)
    return dict(**proposal, message_id=message_id)


@router.post("/approve")
async def approve(entry: Approval):
    async with database.AsyncSessionLocal() as db:
        original = await db.scalar(select(Message.content).join(Conversation).where(
            Message.id == entry.message_id, Message.role == "user",
            Conversation.device_source == explicit.source()))
        proposal = candidate(original) if original else None
        if not proposal or entry.scope != proposal["scope"] or await paused(db):
            raise HTTPException(409, "Suggestion unavailable or learning paused.")
    return await explicit.write(entry, "Suggestion", reference=entry.message_id)
