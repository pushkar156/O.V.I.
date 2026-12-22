"""Read-only answers from approved records. Never forward recalled text to an action handler."""
from datetime import datetime
import re

from core.memory import project_state, summary


def intent(question):
    q = " ".join(question.casefold().strip(" .?!।\n").split())
    q = re.sub(r"^(?:please |can you |could you |remind me )", "", q)
    decision = re.fullmatch(r"(?:what did (?:we|i) decide|what (?:was|were) (?:our|my|the) decisions?"
                            r"|what have we decided|what did we agree on)(?: (?:on |for )?(.+))?", q)
    if decision:
        return "decisions", decision[1] or ""
    marathi = re.fullmatch(r"(?:(काल|आज) )?(?:आपण )?काय ठरवलं(?: होतं)?", q)
    if marathi:
        return "decisions", marathi[1] or ""
    if re.fullmatch(r"(?:where did (?:we|i) (?:stop|leave off)|where were we|what was pending"
                    r"|what(?:'s| is) (?:pending|next)|आपण कुठे थांबलो होतो)", q):
        return "status", ""
    if re.fullmatch(r"(?:continue from (?:there|where we (?:stopped|left off))|resume(?: (?:our |my |the )?"
                    r"(?:project|task|work))?|pick up where we left off|पुढे चालू ठेव)", q):
        return "continue", ""
    return None


def plan_lines(snapshot):
    plan = snapshot["plan"]
    if not plan["recall"] or not plan["goal"]:
        return []
    when = datetime.fromisoformat(snapshot["updated"]).astimezone()
    lines = [f"Project record · {snapshot['project'] or 'Personal'} · {when:%Y-%m-%d %H:%M} · revision {snapshot['revision']}",
             f"{plan['status'].capitalize()} · {plan['goal']}"]
    for key, title in [("milestones", "Milestones"), ("verified", "Last verified by you"),
                       ("blockers", "Blockers"), ("next_action", "Next action")]:
        if plan[key]:
            lines.append(f"{title} · {plan[key]}")
    return lines


def latest(items):
    # Keep the latest state of each explicitly named activity. Completion closes that item.
    result = []
    seen = set()
    for item in items:
        if item["kind"] not in {"Next step", "Postponed", "Completed", "Open question", "Blocker"}:
            continue
        key = " ".join(item["value"].casefold().strip(" .!?").split())
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


async def respond(request):
    action, value = request
    try:
        day = summary.requested_day(value)
    except ValueError:
        return summary.DATE_HINT
    items = await summary.records(day)
    decisions = [r for r in items if r["kind"] == "Decision"]
    if action == "decisions":
        if not decisions:
            return "No decision found in allowed history for that date or scope. Which chat or date should I check?"
        return "Recorded decisions from your messages\n\n" + summary.render(decisions)
    snapshot = await project_state.current()
    plan = plan_lines(snapshot)
    tasks = latest(items)
    if not (plan or tasks or decisions):
        return ("No evidence in allowed history or enabled project notes. "
                "Which chat should I use? You can enable one in Settings.")
    sections = []
    if plan:
        sections.append("\n".join(plan))
    if decisions:
        sections.append(summary.render(decisions[:3]))
    if tasks:
        sections.append(summary.render(tasks[:6]))
    if action == "continue":
        pending = [t for t in tasks if t["kind"] in {"Postponed", "Next step"}]
        if plan and snapshot["plan"]["next_action"]:
            sections.append("Shall we start with the next action from your project record?")
        elif len(pending) == 1:
            sections.append("Would you like to work on that task now?")
        else:
            sections.append("Which next step do you mean?")
        sections.append("No action taken. Earlier approvals do not carry over.")
    return "\n\n".join(sections)
