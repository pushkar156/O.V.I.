"""Extract attributed user statements on demand. Never promote a model reply to evidence."""
from datetime import date, timedelta, timezone
import re

from core.memory import database

PATTERNS = (
    ("Decision", r"(?:decision|we (?:have )?decided(?: to| on| that)?|i decided(?: to| on| that)?|निर्णय|आपण ठरवलं)"),
    ("Open question", r"(?:open question|unresolved question|question|प्रश्न)"),
    ("Postponed", r"(?:(?:we |i )?(?:postponed|deferred)|put off|पुढे ढकलले)"),
    ("Next step", r"(?:next (?:step|action|task)|todo|we still need to|पुढील काम)"),
    ("Completed", r"(?:completed|finished|we finished|पूर्ण झाले)"),
    ("Blocker", r"(?:blocked by|blocker|अडथळा)"),
)
PREFIX = re.compile(r"^(?:correction|actually|दुरुस्ती)[:,]?\s+", re.I)
DATE_HINT = "Which date did you mean? Use today, yesterday or YYYY-MM-DD."


def requested_day(value):
    word = value.strip().rstrip("?.!").casefold()
    if not word:
        return None
    today = date.today()
    if word in {"today", "आज"}:
        return today
    if word in {"yesterday", "काल"}:
        return today - timedelta(days=1)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", word):
        raise ValueError(DATE_HINT)
    return date.fromisoformat(word)


def statements(content):
    for line in re.split(r"\n+|(?<=[.!?।])\s+", content.strip()):
        line = line.strip(" -*\t")
        correction = bool(PREFIX.match(line))
        line = PREFIX.sub("", line)
        for kind, pattern in PATTERNS:
            match = re.fullmatch(pattern + r"(?:\s*[:—-]\s*|\s+)(.+)", line, re.I)
            if match and (kind == "Open question" or not line.endswith("?")):
                yield kind, match[1], correction
                break


async def records(day=None):
    from core.memory.continuity import permitted, cite
    async with database.AsyncSessionLocal() as db:
        history = [m async for m in permitted(db)]
    items = []
    for message in reversed(history):
        local = message.timestamp.replace(tzinfo=timezone.utc).astimezone()
        for kind, body, correcting in statements(message.content):
            if correcting:
                prior = next((i for i in reversed(items) if i["chat"] == message.conversation_id
                              and i["kind"] == kind), None)
                if prior:
                    items.remove(prior)
            items.append(dict(chat=message.conversation_id, turn=message.id, kind=kind,
                              value=body[:600], source=cite(message), day=local.date().isoformat()))
    return [r for r in reversed(items) if day is None or r["day"] == day.isoformat()]


def render(items):
    return "\n\n".join(f"{r['kind']} · {r['value']}\n{r['source']}" for r in items[:12])


async def summary_request(question):
    match = re.fullmatch(r"(?:summari[sz]e (?:my |our )?(?:chats|history)|chat summary|/summary|सारांश)"
                         r"(?: (?:for |on )?(.+?))?[.?!]?", question.strip(), re.I)
    if not match:
        return None
    try:
        day = requested_day(match[1] or "")
    except ValueError:
        return DATE_HINT
    items = await records(day)
    if not items:
        return "No matching evidence in allowed chats. Choose chats in Settings or specify a different date."
    return "From your allowed messages · derived summary\n\n" + render(items)
