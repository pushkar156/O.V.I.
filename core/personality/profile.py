"""Local installation preferences. Never import a user's name from source defaults."""
import unicodedata
import os
import re
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, text as sql
from sqlalchemy.exc import SQLAlchemyError

from core.memory import database, explicit
from core.memory.schema import LocalProfile, SavedFact, WithheldFact

router = APIRouter(prefix="/api/profile")


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(default="", max_length=64)
    language: Literal["Match message", "English", "Marathi", "Marathi + English"] = "Match message"
    tone: Literal["Warm", "Neutral", "Formal"] = "Warm"
    length: Literal["Concise", "Balanced", "Detailed"] = "Balanced"
    level: Literal["Adaptive", "Beginner", "Technical"] = "Adaptive"

    @field_validator("name")
    @classmethod
    def valid_name(cls, value):
        if value and (not any(c.isalpha() for c in value) or explicit.SECRET.search(value)
                      or any(unicodedata.category(c)[0] not in "LM" and c not in " .-'’" for c in value)):
            raise ValueError("Use a name in your preferred script.")
        return value


class Update(Preferences):
    revision: int = Field(ge=0)
    confirm_conflict: bool = False


async def read(db):
    row = await db.get(LocalProfile, 1)
    return (Preferences(**row.preferences), row.revision) if row else (Preferences(), 0)


@router.get("")
async def current():
    try:
        async with database.AsyncSessionLocal() as db:
            prefs, revision = await read(db)
            return dict(**prefs.model_dump(), revision=revision)
    except (SQLAlchemyError, ValueError):
        raise HTTPException(503, "Local profile unavailable. Check storage.")


@router.post("")
async def save(update: Update):
    if os.getenv("OVI_GUEST") == "1":
        raise HTTPException(403, "Guest sessions cannot save profiles.")
    try:
        async with database.AsyncSessionLocal.begin() as db:
            # Serialize profile edits from separate desktop launches.
            await db.execute(sql("BEGIN IMMEDIATE"))
            old, revision = await read(db)
            if revision != update.revision:
                raise HTTPException(409, "Profile changed. Reload before editing.")
            if old.name != update.name:
                if not update.confirm_conflict:
                    rows = await db.scalars(select(SavedFact.text).where(SavedFact.scope == "personal"))
                    if any(explicit.name_fact(text) for text in rows):
                        raise HTTPException(409, "A saved fact describes your name. Confirm that Profile takes precedence.")
                await explicit.invalidate(db, "personal")
                from core.memory.schema import TurnUse
                from sqlalchemy import update as update_rows
                await db.execute(update_rows(TurnUse).values(hidden=1))
                if old.name:
                    former = re.compile(r"(?<!\w)" + re.escape(old.name) + r"(?!\w)", re.I)
                    for row in await db.scalars(select(SavedFact)):
                        if former.search(row.text):
                            await db.merge(WithheldFact(fact_id=row.id))
            values = update.model_dump(exclude={"revision", "confirm_conflict"})
            await db.merge(LocalProfile(id=1, preferences=values, revision=revision + 1))
        return dict(**values, revision=revision + 1)
    except (SQLAlchemyError, ValueError):
        raise HTTPException(503, "Profile could not be saved. Check local storage.")
