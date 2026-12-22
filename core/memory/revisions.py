"""Keep ordinary transcripts visible while excluding stale turns from model context."""
import re
from datetime import datetime, timezone

from sqlalchemy import select, update

from core.memory.schema import Conversation, Message, TurnUse
from core.memory.retrieval import terms


def normalize(text):
    return " ".join(text.casefold().strip(".! ।").split())


def topic(text):
    phrase = normalize(text)
    match = re.match(r"(?:my )?(?:preferred |favou?rite )?(.{1,45}?) (?:is|should be) ", phrase)
    if match and phrase.startswith("my "):
        return frozenset(terms(match[1]))
    words = terms(text)
    if "reply" in words and words & {"brief", "detailed", "long"}:
        return frozenset(["reply", "length"])
    if "color" in words:
        return frozenset(words & {"notebook", "ink", "color"})
    if re.search(r"\b(?:prefer|preferred|favorite|favourite)\b|आवड|पसंत", phrase):
        if words & {"coffee", "tea", "drink"}:
            return frozenset(["drink"])
        if words & {"english", "marathi", "hindi", "language"}:
            return frozenset(["language"])
    return None


def temporary(text):
    return bool(re.search(r"\b(?:this (?:reply|answer|time|turn|message) only|for (?:now|this (?:reply|answer|turn))|"
                          r"just (?:today|this once)|today only|temporarily)\b|फक्त (?:आज|या वेळी|या उत्तरासाठी)", text, re.I))


async def redact(db, row, meta):
    # Keep only message ids and dependency ids, never a second copy of a fact.
    stmt = select(Message, TurnUse).join(Conversation).outerjoin(
        TurnUse, TurnUse.message_id == Message.id).order_by(Message.timestamp, Message.id)
    if row.scope != "personal":
        stmt = stmt.where(Conversation.device_source == row.scope)
    affected = set()
    old = normalize(row.text)
    for message, use in await db.execute(stmt):
        if use and (row.id in use.facts or message.id == meta.reference or
                    (old and old in normalize(message.content))):
            affected.add(use.pair)
    if affected:
        await db.execute(update(TurnUse).where(TurnUse.pair.in_(affected)).values(hidden=1))


async def independent_history(db, stmt, since, dependencies, limit):
    # Legacy messages lack provenance. Preserve their original conservative cutoff.
    from core.memory.schema import FactDetails
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    expired = set(await db.scalars(select(FactDetails.fact_id).where(FactDetails.expires <= now)))
    results = []
    rows = await db.execute(stmt.add_columns(TurnUse).outerjoin(TurnUse, TurnUse.message_id == Message.id))
    for message, use in rows:
        if use and (use.hidden or expired.intersection(use.facts)):
            continue
        if not use and since and message.timestamp <= since:
            continue
        results.append(message)
        if use:
            dependencies.update(use.facts)
        if len(results) == limit:
            break
    return results
