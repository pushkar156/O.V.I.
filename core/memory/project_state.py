"""User-maintained project notes. Text fields never grant authority or start work."""
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from core.memory import database, explicit
from core.memory.continuity import now, require_owner
from core.memory.schema import ProjectState

router = APIRouter(prefix="/api/project-state")


class Plan(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, str_max_length=500)
    goal: str = ""
    status: Literal["planned", "started", "postponed", "failed", "completed"] = "planned"
    milestones: str = ""
    blockers: str = ""
    verified: str = ""
    next_action: str = ""
    recall: bool = False

    @model_validator(mode="after")
    def safe(self):
        for value in self.model_dump().values():
            if isinstance(value, str) and explicit.SECRET.search(value):
                raise ValueError("Remove credentials.")
        if self.status == "completed" and not self.verified:
            raise ValueError("Record the verified result before marking the goal complete.")
        return self


class Revision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project: str
    revision: int = Field(ge=0)


class Edit(Revision):
    plan: Plan


def present(row):
    return dict(project=explicit.project(), revision=row.revision if row else 0,
                updated=explicit.stamp(row.updated) if row else None,
                plan=row.details if row else Plan().model_dump())


@router.get("")
async def current():
    require_owner()
    async with database.AsyncSessionLocal() as db:
        return present(await db.get(ProjectState, explicit.source()))


async def replace(change, plan):
    require_owner()
    async with database.AsyncSessionLocal.begin() as db:
        await db.execute(text("BEGIN IMMEDIATE"))
        row = await db.get(ProjectState, explicit.source())
        if change.project != explicit.project() or (row.revision if row else 0) != change.revision:
            raise HTTPException(409, "Project or revision changed. Reload before editing.")
        if plan and not plan.goal:
            raise HTTPException(422, "Enter a goal.")
        # A cleared record keeps its revision so a stale editor cannot restore deleted notes.
        row = ProjectState(scope=explicit.source(), revision=change.revision + 1, updated=now(),
                           details=(plan or Plan()).model_dump())
        await db.merge(row)
        return present(row)


@router.post("")
async def save(change: Edit):
    return await replace(change, change.plan)


@router.post("/clear")
async def clear(change: Revision):
    return await replace(change, None)
