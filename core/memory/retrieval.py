"""Rank only eligible facts. A pin boosts relevance but cannot create a match."""
import re
import unicodedata
from datetime import datetime, timezone

# Concept hints complement the installed English-oriented embedding model.
GROUPS = {
    "color": "colour shade hue रंग रंगाची रंगाचा रंगात छटा",
    "notebook": "notepad journal diary वही वहीचा वहीसाठी वहीची डायरी",
    "ink": "शाई शाईचा शाईची",
    "tea": "चहा चहाचा चहात चहाची",
    "coffee": "कॉफी कॉफीची कॉफीत",
    "language": "languages भाषा भाषेत भाषेचा",
    "reply": "answer answers replies response responses उत्तर उत्तरे उत्तरं प्रतिसाद",
    "brief": "concise short shorter brevity थोडक्यात संक्षिप्त लहान",
    "drink": "beverage beverages drinks sip पिण्यासाठी पेय प्यायला पितो",
    "goal": "ambition objective target उद्दिष्ट ध्येय",
    "editor": "ide एडिटर संपादक",
    "music": "song songs संगीत गाणी",
    "food": "meal dish cuisine पदार्थ जेवण खायला",
}
ALIASES = {alias: key for key, words in GROUPS.items() for alias in words.split()}
STOP = set(("a about am an and are at be can choose chose do does for from have i in is it like me my of on only "
            "or prefer preferred favorite favourite please tell the this to unknown use what which with would you "
            "मला माझा माझी माझे माझं मी आवडते आवडतो कोणता कोणती कोणते काय आहे आहेस सांग").split())


def terms(text):
    raw = unicodedata.normalize("NFC", text.casefold())
    return {ALIASES.get(t, t) for t in re.findall(r"[a-z0-9]+|[\u0900-\u0963]+", raw)
            if t not in STOP}


def rank(query, rows, vector, cosine):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    words = terms(query)
    direct = re.search(r"(?:memory|fact|आठवण)\s*#?\s*(\d{1,18})\b", query, re.I)
    ranked = []
    for row, meta in rows:
        if meta.expires and meta.expires <= now:
            continue
        matches = words & terms(row.text)
        similarity = cosine(vector, row.vector) if vector else 0
        if direct:
            if row.id != int(direct[1]):
                continue
            reason, score = "memory number", 10
        elif matches:
            reason = "shared keywords or translated concepts"
            score = 1 + len(matches) / max(len(words), 1) + max(0, similarity) * .2
        elif similarity >= .55:
            reason, score = "semantic similarity", similarity
        else:
            continue
        age = max(0, (now - row.updated).days)
        score += .06 * meta.pinned + .04 / (1 + age / 30)
        ranked.append((score, row.updated, row.id, row, reason))
    selected = []
    remaining = 1200
    for _, _, _, row, reason in sorted(ranked, reverse=True):
        if len(row.text) <= remaining:
            remaining -= len(row.text)
            selected.append(dict(id=row.id, scope=row.scope, text=row.text, reason=reason))
            if len(selected) == 4:
                break
    return selected
