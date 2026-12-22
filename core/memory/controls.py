"""Scoped operations with optimistic revisions and atomic writes."""
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import select, text

from core.memory import database, explicit
from core.memory.schema import FactDetails, SavedFact

router = APIRouter(prefix="/api/memory-controls")


class Change(BaseModel):
    expected: str
    pinned: bool | None = None
    expires: AwareDatetime | None = None


class Selection(BaseModel):
    versions: dict[int, str] = Field(min_length=1, max_length=500)


async def checked(db, versions):
    rows = []
    for key, expected in versions.items():
        row = await explicit.find(db, key)
        if explicit.stamp(row.updated) != expected:
            raise HTTPException(409, "Selection changed. Refresh and review it again.")
        rows.append(row)
    return rows


@router.post("/change/{key}")
async def change(key: int, update: Change):
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        row, = await checked(db, {key: update.expected})
        meta = await db.get(FactDetails, key)
        if update.pinned is not None:
            meta.pinned = int(update.pinned)
        if "expires" in update.model_fields_set:
            meta.expires = update.expires.astimezone(timezone.utc).replace(tzinfo=None) if update.expires else None
            await explicit.invalidate(db, row.scope)
        row.updated = datetime.now(timezone.utc).replace(tzinfo=None)
        return explicit.public(row, meta)


@router.post("/delete")
async def delete(selection: Selection):
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        rows = await checked(db, selection.versions)
        for row in rows:
            await explicit.remove(db, row)
    return {"deleted": len(rows)}


@router.post("/export")
async def export(selection: Selection):
    async with database.AsyncSessionLocal() as db:
        await db.execute(text("BEGIN"))
        rows = await checked(db, selection.versions)
        return {"version": 1, "memories": [
            explicit.public(row, await db.get(FactDetails, row.id)) for row in rows]}


@router.post("/rebuild")
async def rebuild():
    # No independent index or cache. Replace SQLite vectors only after all embeddings succeed.
    snapshot = (await explicit.listing())["items"]
    vectors = {row["id"]: await explicit.embed(row["text"]) for row in snapshot}
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        rows = await checked(db, {row["id"]: row["updated"] for row in snapshot})
        for row in rows:
            row.vector = vectors[row.id]
    return {"rebuilt": len(vectors)}
