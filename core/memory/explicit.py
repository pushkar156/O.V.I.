"""SQLite-backed explicit memory for the isolated desktop."""
import asyncio
import math
import os
import re
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, func, text as sql

from core.llm.ollama_client import ollama_client
from core.memory import database, retrieval, revisions
from core.memory.schema import ContextBoundary, SavedFact, WithheldFact, FactDetails, TurnUse

router = APIRouter(prefix="/api/memory")
SECRET = re.compile(
    r"(?i)\b(password|passphrase|pin code|api[ _-]?key|private key|secret|access token|"
    r"bearer|recovery phrase|otp|पासवर्ड|गुप्तशब्द|auth token|seed phrase|security code|"
    r"access[_-]token|refresh[_-]token|client[_ -]secret|one[- ]time (?:password|code))\b|"
    r"\b(?:pin|cvv)\s*(?:is|[:=])?\s*\d{3,8}\b|://[^/\s]+:[^/\s]+@|"
    r"(?:sk-|gh[pousr]_|github_pat_)[\w-]{10,}|AKIA[A-Z0-9]{16}|"
    r"(?:password|token|passwd|pwd|cookie|secret|api[_ -]?key)\s*[:=]|(?:\d[ -]?){13,19}\b"
)


class Entry(BaseModel):
    text: str
    scope: Literal["personal", "project"] = "personal"
    kind: Literal["fact", "preference", "goal", "person", "decision"] | None = None
    expected: str | None = None


def classify(text, scope):
    if re.search(r"\b(my goal|i aim|i plan to|i want to learn)\b|ध्येय|उद्दिष्ट", text, re.I):
        return "goal"
    if re.search(r"\b(my (friend|brother|sister|manager|colleague|partner))\b|मित्र|मैत्रीण", text, re.I):
        return "person"
    if re.search(r"\b(prefer|preferred|like|favorite|favourite|always|usually|rather|work best with)\b|आवड|पसंत|नेहमी", text, re.I):
        return "preference"
    if scope.startswith("project:") and re.search(r"\b(use|decided|chose|adopted)\b|ठरवल", text, re.I):
        return "decision"
    return "fact"


def stamp(dt):
    return dt.replace(tzinfo=timezone.utc).isoformat() if dt else None


async def backfill():
    # The only known timestamp for pre-migration entries is their last approval.
    from sqlalchemy import text
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        rows = await db.scalars(select(SavedFact).where(~SavedFact.id.in_(select(FactDetails.fact_id))))
        for row in rows:
            db.add(FactDetails(fact_id=row.id, kind=classify(row.text, row.scope),
                               reference=f"legacy:{row.id}", created=row.updated, confirmed=row.updated))


def name_fact(text):
    return bool(re.search(r"(?i)\b(my (?:preferred |full |first )?name|call me|i go by)\b|माझं नाव|माझे नाव", text))


def project():
    return os.getenv("OVI_PROJECT", "")


def source():
    return "project:" + project() if project() else "desktop"


def scopes():
    return ["personal", source()] if project() else ["personal"]


def public(row, meta):
    return dict(id=row.id, text=row.text, scope=row.scope, source=row.source,
                updated=stamp(row.updated), kind=meta.kind, reference=meta.reference,
                created=stamp(meta.created), confirmed=stamp(meta.confirmed), expires=stamp(meta.expires),
                pinned=bool(meta.pinned), corrections=meta.corrections)


async def embed(text):
    try:
        async with asyncio.timeout(40):
            vector = await ollama_client.get_embeddings(text)
    except (TimeoutError, ConnectionError, OSError):
        vector = None
    if not vector:
        raise HTTPException(503, "Memory unavailable. Check the local nomic-embed-text model.")
    return vector


@router.get("")
async def listing():
    if os.getenv("OVI_GUEST") == "1":
        return {"project": "", "items": []}
    async with database.AsyncSessionLocal() as db:
        rows = await db.execute(select(SavedFact, FactDetails).join(FactDetails).where(
            SavedFact.scope.in_(scopes())).order_by(SavedFact.updated.desc()))
        return {"project": project(), "items": [public(row, meta) for row, meta in rows]}


async def write(entry, origin, *, fact_id=None, reference=None):
    if os.getenv("OVI_GUEST") == "1":
        raise HTTPException(403, "Guest sessions cannot save memories.")
    text = entry.text.strip()
    if not 1 <= len(text) <= 1000 or SECRET.search(text):
        raise HTTPException(422, "Use a short non-sensitive fact without credentials.")
    if entry.scope == "project" and not project():
        raise HTTPException(422, "Start local chat with --project NAME to save a project fact.")
    vector = await embed(text)
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(sql("BEGIN IMMEDIATE"))
        scope = "personal" if entry.scope == "personal" else source()
        if fact_id is not None:
            row = await find(db, fact_id)
            scope = row.scope
            if entry.expected and entry.expected != stamp(row.updated):
                raise HTTPException(409, "Memory changed. Reopen it before editing.")
        if origin == "Suggestion":
            from core.memory.learning import paused
            from core.memory.schema import Message
            original = await db.get(Message, reference)
            if await paused(db) or not original:
                raise HTTPException(409, "Suggestion expired or paused.")
        topic = revisions.topic(text)
        for other in await db.scalars(select(SavedFact).where(SavedFact.scope == scope)):
            if other.id == fact_id:
                continue
            if revisions.normalize(other.text) == revisions.normalize(text):
                if fact_id is not None:
                    raise HTTPException(409, f"Already saved as #{other.id}.")
                return public(other, await db.get(FactDetails, other.id))
            if topic and topic == revisions.topic(other.text):
                raise HTTPException(409, f"Possible conflict with #{other.id}. Review it in Memory and edit it to confirm.")
        if fact_id is None:
            row = SavedFact(scope=scope)
            db.add(row)
        else:
            await revisions.redact(db, row, await db.get(FactDetails, row.id))
            withheld = await db.get(WithheldFact, fact_id)
            if withheld:
                await db.delete(withheld)
            await invalidate(db, row.scope)
        row.text, row.vector, row.source = text, vector, origin
        row.updated = datetime.now(timezone.utc).replace(tzinfo=None)
        await db.flush()
        meta = await db.get(FactDetails, row.id)
        if not meta:
            meta = FactDetails(fact_id=row.id, created=row.updated)
            db.add(meta)
        else:
            # Retain correction timestamps, never copies of superseded values.
            meta.corrections = (meta.corrections + [stamp(row.updated)])[-20:]
        meta.confirmed = row.updated
        meta.reference = reference or f"{origin}:{row.id}"
        meta.kind = entry.kind or classify(text, row.scope)
        if origin == "Suggestion":
            for use in await db.scalars(select(TurnUse).where(TurnUse.pair == reference)):
                use.facts = sorted(set(use.facts) | {row.id})
                if revisions.normalize(original.content) != revisions.normalize(text):
                    use.hidden = 1
        await db.flush()
        return public(row, meta)


async def find(db, fact_id):
    if os.getenv("OVI_GUEST") == "1":
        raise HTTPException(403, "Guest sessions cannot access saved memories.")
    row = await db.get(SavedFact, fact_id)
    if not row or row.scope not in scopes():
        raise HTTPException(404, "No such memory in this scope.")
    return row


async def invalidate(db, scope):
    await db.merge(ContextBoundary(scope=scope, changed=datetime.now(timezone.utc).replace(tzinfo=None)))


@router.post("")
async def add(entry: Entry):
    return await write(entry, "Memory")


@router.patch("/{fact_id}")
async def edit(fact_id: int, entry: Entry):
    return await write(entry, "Memory", fact_id=fact_id)


@router.delete("/{fact_id}")
async def forget(fact_id: int):
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(sql("BEGIN IMMEDIATE"))
        row = await find(db, fact_id)
        await remove(db, row)
    return {"deleted": fact_id}


async def remove(db, row):
    meta = await db.get(FactDetails, row.id)
    await revisions.redact(db, row, meta)
    withheld = await db.get(WithheldFact, row.id)
    if withheld:
        await db.delete(withheld)
    await invalidate(db, row.scope)
    await db.delete(meta)
    await db.flush()
    await db.delete(row)


def cosine(a, b):
    if len(a) != len(b):
        return 0
    norm = math.hypot(*a) * math.hypot(*b)
    return sum(x * y for x, y in zip(a, b)) / norm if norm else 0


async def boundary(db):
    return await db.scalar(select(func.max(ContextBoundary.changed)).where(
        ContextBoundary.scope.in_(scopes())))


async def current_boundary():
    async with database.AsyncSessionLocal() as db:
        return await boundary(db)


async def context(query, *, skip_lookup=False):
    async with database.AsyncSessionLocal() as db:
        since = await boundary(db)
        if skip_lookup or os.getenv("OVI_GUEST") == "1":
            return since, [], False
        rows = (await db.execute(select(SavedFact, FactDetails).join(FactDetails).where(
            SavedFact.scope.in_(scopes()), ~SavedFact.id.in_(select(WithheldFact.fact_id))))).all()
    if not rows:
        return since, [], False
    try:
        async with asyncio.timeout(8):
            vector = await embed(query)
    except (HTTPException, TimeoutError):
        vector = None
    return since, retrieval.rank(query, rows, vector, cosine), vector is None


async def command(message):
    text = message.strip()
    if re.fullmatch(r"/?(?:(?:list|show) (?:my )?memories|memories)[.!?]?", text, re.I):
        rows = (await listing())["items"]
        # Render locally without sending private facts to the model or transcript.
        return "\n\n".join(
            f"#{row['id']} · {row['scope']} · {row['source']} · {row['updated']}\n\n{row['text']}"
            for row in rows
        ) or "No saved memories in this scope."
    if re.fullmatch(r"/?remember(?: this| that| project| personal)?[: ]*", text, re.I):
        raise HTTPException(422, "Include the fact to remember.")
    match = re.fullmatch(
        r"(?:/?remember (project|personal):|/?remember (?:this|that)\b|/remember\b|remember:)"
        r"[:\s]*(.+)", text, re.I | re.S)
    if match:
        row = await write(Entry(text=match[2], scope=(match[1] or "personal").lower()), "Chat")
        return f"Saved memory #{row['id']} ({row['scope']})."
    match = re.fullmatch(r"/?edit(?: memory)? #?(\d{1,18})[:\s]+(.+)", text, re.I | re.S)
    if match:
        row = await write(Entry(text=match[2]), "Chat", fact_id=int(match[1]))
        return f"Updated memory #{row['id']}."
    match = re.fullmatch(r"/?forget(?: memory| this)?[:\s]+(.+)", text, re.I | re.S)
    if match:
        target = match[1].strip()
        if re.fullmatch(r"#?\d{1,18}", target):
            number = int(target.lstrip("#"))
        else:
            hits = [r["id"] for r in (await listing())["items"] if r["text"].casefold() == target.casefold()]
            if len(hits) != 1:
                raise HTTPException(422, "Use Forget with the exact memory number from Memory.")
            number = hits[0]
        await forget(number)
        return f"Forgot memory #{number}."
    if re.match(r"/?(remember|forget|edit memory)\b", text, re.I):
        raise HTTPException(422, "Use Remember this: <fact>, Edit memory #1: <fact>, or Forget #1.")
    return None
