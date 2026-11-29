#!/usr/bin/env python3
"""
Generate training conversations for Hermione's assistant.

Each example is a random project (people, statuses, issues, sprints), a
request written the way people type, and the tool calls that carry it out.
Output is OpenAI-style chat JSONL with tools, which the Hugging Face chat
templates for Qwen2.5, Llama 3.x and others accept directly.

    python3 generate_dataset.py --count 30000 --out data
    # -> data/train.jsonl, data/val.jsonl, data/test.jsonl

No third-party packages and no network. Deterministic with --seed.
"""
import argparse
import json
import random
from datetime import date, timedelta


def next_week(today):
    """"Mon 2026-11-30, Tue 2026-12-01, …": the dates the app's context lists after today."""
    return ", ".join("%s %s" % ((today + timedelta(days=i)).strftime("%a"), (today + timedelta(days=i)).isoformat()) for i in range(1, 8))
from pathlib import Path

HERE = Path(__file__).parent
CATALOG = json.loads((HERE / "tools.json").read_text())
TOOLS = CATALOG["tools"]
WEB_TOOLS = CATALOG.get("webTools", [])

FIRST = ["Ada", "Ben", "Chloé", "Dev", "Elif", "Farah", "Gus", "Hana", "Ivan", "Jules", "Kofi", "Lena", "Mateo", "Nia", "Omar", "Priya", "Quinn", "Rosa", "Sam", "Tariq", "Uma", "Vik", "Wen", "Yara", "Zoe", "Noah", "Mina", "Samir", "Aiko", "Lucas"]
LAST = ["Okafor", "Lindqvist", "Nair", "Berg", "Calder", "Rahman", "Okonkwo", "Silva", "Tanaka", "Kowalski", "Haddad", "Moreau", "Novak", "Reyes", "Chen", "Patel", "Ivanova", "Kim", "Mensah", "Fischer"]
PROJECTS = [("Website relaunch", "WEB"), ("Mobile app", "APP"), ("Payments", "PAY"), ("Hermione", "HER"), ("Data platform", "DATA"), ("Onboarding", "ONB"), ("Thesis", "THE"), ("Garden club site", "GAR"), ("Billing", "BIL"), ("Search", "SRCH"), ("Infra", "OPS"), ("Marketing site", "MKT")]
WORKFLOWS = [
    ["To do", "In progress", "In review", "Done"],
    ["Backlog", "To do", "Doing", "Done"],
    ["Open", "In progress", "QA", "Closed"],
    ["To do", "In progress", "Blocked", "In review", "Done"],
]
VERBS = ["Fix", "Add", "Update", "Remove", "Write", "Design", "Test", "Refactor", "Investigate", "Document", "Migrate", "Speed up", "Review", "Set up", "Clean up"]
OBJECTS = ["login on Safari", "the checkout button", "password reset email", "dark mode colours", "the export to CSV", "onboarding screens", "search results page", "API rate limits", "billing webhooks", "the pricing table", "mobile navigation", "error messages", "the settings page", "invoice PDFs", "the release checklist", "push notifications", "image uploads", "the analytics dashboard", "account deletion", "the date picker", "flaky tests", "the sign-up form", "caching for reports", "the footer links", "keyboard shortcuts"]
LABELS = ["frontend", "backend", "design", "auth", "billing", "ux", "infra", "docs", "mobile", "perf", "security", "api", "copy"]
PAGE_TITLES = ["Release checklist", "Onboarding guide", "Architecture overview", "Meeting notes", "Retro notes", "API conventions", "On-call runbook", "Design principles", "Q3 goals", "Reading notes", "Interview questions", "How we work"]
ACCENTS = {"blue": ["blue", "indigo"], "violet": ["purple", "violet"], "teal": ["green", "emerald", "teal"], "orange": ["orange"], "rose": ["red", "pink", "rose"], "amber": ["yellow", "amber", "gold"], "slate": ["grey", "gray", "graphite", "black and white"]}
VIEWS = {"board": ["board", "kanban"], "backlog": ["backlog"], "issues": ["issues", "issue list", "all tickets"], "sprints": ["sprints", "sprint planning"], "roadmap": ["roadmap", "timeline"], "releases": ["releases"], "pages": ["pages", "handbook", "docs", "wiki"], "inbox": ["inbox", "notifications"], "settings": ["settings", "preferences"], "home": ["home", "dashboard"]}
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
PRIORITY_WORDS = {"highest": ["urgent", "critical", "top priority", "highest priority", "a blocker"], "high": ["high priority", "important"], "medium": ["medium priority", "normal priority"], "low": ["low priority", "minor"], "lowest": ["lowest priority", "trivial"]}


def make_workspace(rng):
    name, key = rng.choice(PROJECTS)
    names = rng.sample(FIRST, rng.randint(3, 7))
    people = [{"name": f"{first} {rng.choice(LAST)}", "handle": first.lower().replace("é", "e")} for first in names]
    statuses = rng.choice(WORKFLOWS)
    today = date(2026, rng.randint(1, 12), rng.randint(1, 28))
    sprints = [{"name": f"Sprint {n}", "state": "closed"} for n in range(1, rng.randint(1, 4))]
    if rng.random() < 0.8:
        sprints.append({"name": f"Sprint {len(sprints) + 1}", "state": "active"})
    if rng.random() < 0.5:
        sprints.append({"name": f"Sprint {len(sprints) + 1}", "state": "future"})
    issues = []
    for number in range(1, rng.randint(8, 30)):
        issues.append({
            "key": f"{key}-{number}",
            "summary": f"{rng.choice(VERBS)} {rng.choice(OBJECTS)}",
            "status": rng.choice(statuses),
            "priority": rng.choice(["highest", "high", "medium", "medium", "low"]),
            "assignee": rng.choice(people)["handle"] if rng.random() < 0.8 else None,
            "points": rng.choice([1, 2, 3, 5, 8, None]),
            "type": rng.choice(["story", "task", "task", "bug", "epic"]),
        })
    pages = rng.sample(PAGE_TITLES, rng.randint(0, 6))
    trash = rng.choice([0, 0, 0, 1, 3, 12])
    return {"name": name, "key": key, "people": people, "me": people[0], "statuses": statuses, "sprints": sprints, "issues": issues, "today": today, "pages": pages, "trash": trash}


def context(ws, current=None):
    lines = [
        f"Project: {ws['name']} (key {ws['key']}). Today: {ws['today'].isoformat()} ({ws['today'].strftime('%A')}). Next 7 days: {next_week(ws['today'])}.",
        f"You are helping @{ws['me']['handle']}." + (f" The open issue is {current}." if current else ""),
        f"Statuses: {', '.join(ws['statuses'])}.",
        "People: " + ", ".join(f"@{p['handle']} ({p['name']})" for p in ws["people"]) + ".",
        "Sprints: " + (", ".join(f"{s['name']} [{s['state']}]" for s in ws["sprints"]) or "none") + ".",
        "Pages: " + (", ".join(ws["pages"]) or "none") + ".",
        f"In the Trash: {ws['trash']} items.",
        "Issues (key | summary | status | priority | assignee | points | type):",
    ]
    for i in ws["issues"]:
        lines.append(f"{i['key']} | {i['summary']} | {i['status']} | {i['priority']} | @{i['assignee'] or '-'} | {i['points'] or '-'}pts | {i['type'].title()}")
    return "\n".join(lines)


# Exactly what the app sends (packages/core/src/assistant/prompt.ts, via `pnpm ai:schema`).
SYSTEM = CATALOG["system"]["offline"] + "\n" + CATALOG["system"]["rules"] + "\n\n"


def casual(rng, text):
    """People type casually: vary case, punctuation and politeness."""
    if rng.random() < 0.25:
        text = text.lower()
    if rng.random() < 0.2:
        text = rng.choice(["please ", "can you ", "could you ", "hey, ", "pls "]) + text[0].lower() + text[1:]
    if rng.random() < 0.15:
        text = text + rng.choice([" please", " thanks", " asap", "!"])
    if rng.random() < 0.3:
        text = text.rstrip(".")
    return text


def due_phrase(rng, today):
    choice = rng.randrange(9)
    if choice == 5:
        return "the day after tomorrow", today + timedelta(days=2)
    if choice == 6:
        d = rng.randrange(7)
        delta = (d - today.weekday()) % 7 or 7
        return f"next {WEEKDAYS[d]}", today + timedelta(days=delta)
    if choice == 7:
        # Friday this week, or next if it's already Friday or later.
        delta = (4 - today.weekday()) % 7 or 7
        return rng.choice(["the end of the week", "end of week"]), today + timedelta(days=delta)
    if choice == 8:
        n = rng.choice([1, 2, 3])
        return {1: "in a week", 2: rng.choice(["in two weeks", "in 2 weeks"]), 3: "in three weeks"}[n], today + timedelta(days=7 * n)
    if choice == 0:
        return "today", today
    if choice == 1:
        return "tomorrow", today + timedelta(days=1)
    if choice == 2:
        d = rng.randrange(7)
        delta = (d - today.weekday()) % 7 or 7
        return WEEKDAYS[d], today + timedelta(days=delta)
    if choice == 3:
        n = rng.randint(2, 14)
        return f"in {n} days", today + timedelta(days=n)
    target = today + timedelta(days=rng.randint(3, 40))
    return target.strftime("%b %-d").lower(), target


def call(tool, /, **args):
    return {"name": tool, "arguments": {k: v for k, v in args.items() if v is not None}}


# --------------------------------------------------------------- generators
# Each returns (user_text, [calls], reply) or None. `cur` is the open issue key or None.

def g_theme(rng, ws, cur):
    theme, phrase = rng.choice([("dark", ["switch to dark mode", "dark theme please", "turn on night mode", "go dark", "make it dark"]), ("light", ["switch to light mode", "light theme", "turn off dark mode", "make it light again"]), ("system", ["match my mac's theme", "follow the system theme", "use the automatic theme"])])
    return rng.choice(phrase), [call("set_theme", theme=theme)], "Done."


def g_text(rng, ws, cur):
    size, phrases = rng.choice([("large", ["make the text bigger", "increase the font size", "bigger font", "I can't read this, larger text"]), ("larger", ["make the text much bigger", "huge text please", "zoom in a lot"]), ("small", ["smaller text", "decrease the font size", "make the font smaller"]), ("normal", ["reset the text size", "normal font size"])])
    return rng.choice(phrases), [call("set_text_size", size=size)], "Done."


def g_accent(rng, ws, cur):
    accent, words = rng.choice(list(ACCENTS.items()))
    return rng.choice(["change the colour to {}", "make it {}", "use a {} accent", "{} theme colour please"]).format(rng.choice(words)), [call("set_accent", accent=accent)], "Changed the colour."


def g_density(rng, ws, cur):
    d, phrases = rng.choice([("compact", ["make it more compact", "fit more on screen", "tighter spacing"]), ("comfortable", ["more breathing room", "comfortable spacing", "it's too cramped"])])
    return rng.choice(phrases), [call("set_density", density=d)], "Done."


def g_navigate(rng, ws, cur):
    if rng.random() < 0.3:
        issue = rng.choice(ws["issues"])["key"]
        return rng.choice(["open {}", "show me {}", "go to {}", "take me to {}"]).format(issue), [call("navigate", issue=issue)], f"Opening {issue}."
    view, words = rng.choice(list(VIEWS.items()))
    return rng.choice(["go to the {}", "open the {}", "show me the {}", "take me to {}"]).format(rng.choice(words)), [call("navigate", view=view)], "Here it is."


def g_move(rng, ws, cur):
    status = rng.choice(ws["statuses"])
    use_cur = cur and rng.random() < 0.35
    keys = [cur] if use_cur else [i["key"] for i in rng.sample(ws["issues"], rng.choice([1, 1, 1, 2, 3]))]
    ref = rng.choice(["this", "it", "this issue"]) if use_cur else " and ".join(keys) if len(keys) < 3 else ", ".join(keys)
    template = rng.choice(["move {r} to {s}", "mark {r} as {s}", "set {r} to {s}", "put {r} in {s}", "{r} is {s} now", "change the status of {r} to {s}"])
    return template.format(r=ref, s=status.lower() if rng.random() < 0.6 else status), [call("update_issues", keys=keys, status=status)], f"Moved {', '.join(keys)} to {status}."


def g_assign(rng, ws, cur):
    person = rng.choice(ws["people"])
    keys = [i["key"] for i in rng.sample(ws["issues"], rng.choice([1, 1, 2]))]
    me = person is ws["me"] and rng.random() < 0.6
    who_text = "me" if me else rng.choice([f"@{person['handle']}", person["name"].split()[0], person["name"]])
    who = "me" if me else person["handle"]
    template = rng.choice(["assign {k} to {p}", "give {k} to {p}", "{p} should take {k}", "hand {k} over to {p}"])
    return template.format(k=" and ".join(keys), p=who_text), [call("update_issues", keys=keys, assignee=who)], f"Assigned {', '.join(keys)}."


def g_priority(rng, ws, cur):
    level, words = rng.choice(list(PRIORITY_WORDS.items()))
    key = rng.choice(ws["issues"])["key"]
    template = rng.choice(["make {k} {w}", "set {k} to {w}", "{k} is {w}", "bump {k} to {w}"])
    return template.format(k=key, w=rng.choice(words)), [call("update_issues", keys=[key], priority=level)], f"{key} is now {level} priority."


def g_due(rng, ws, cur):
    key = rng.choice(ws["issues"])["key"]
    phrase, when = due_phrase(rng, ws["today"])
    template = rng.choice(["{k} is due {d}", "set the due date of {k} to {d}", "{k} needs to be done by {d}", "make {k} due {d}"])
    return template.format(k=key, d=phrase), [call("update_issues", keys=[key], due=when.isoformat())], f"{key} is due {when.isoformat()}."


def g_points(rng, ws, cur):
    key = rng.choice(ws["issues"])["key"]
    points = rng.choice([1, 2, 3, 5, 8, 13])
    template = rng.choice(["estimate {k} at {n} points", "{k} is {n} points", "set {k} to {n} story points", "{n} pts for {k}"])
    return template.format(k=key, n=points), [call("update_issues", keys=[key], points=points)], f"{key} is {points} points."


def g_sprint_move(rng, ws, cur):
    key = rng.choice(ws["issues"])["key"]
    target, phrases = rng.choice([("current", ["add {k} to the current sprint", "pull {k} into this sprint", "put {k} in the sprint"]), ("next", ["move {k} to the next sprint", "push {k} to next sprint"]), ("backlog", ["move {k} back to the backlog", "take {k} out of the sprint", "{k} can wait, put it in the backlog"])])
    return rng.choice(phrases).format(k=key), [call("update_issues", keys=[key], sprint=target)], "Moved."


def g_create(rng, ws, cur):
    summary = f"{rng.choice(VERBS)} {rng.choice(OBJECTS)}"
    kind = rng.choice(["task", "bug", "story", None])
    parts = [rng.choice(["create", "add", "new", "log", "make"]) + (f" a {kind}" if kind else rng.choice([" an issue", " a ticket", ""])) + ": " + summary.lower()]
    args = {"summary": summary, "type": kind}
    if rng.random() < 0.4:
        level, words = rng.choice(list(PRIORITY_WORDS.items()))
        parts.append(rng.choice(words))
        args["priority"] = level
    if rng.random() < 0.4:
        person = rng.choice(ws["people"])
        if person is ws["me"] and rng.random() < 0.5:
            parts.append("for me")
            args["assignee"] = "me"
        else:
            parts.append(f"for @{person['handle']}")
            args["assignee"] = person["handle"]
    if rng.random() < 0.3:
        phrase, when = due_phrase(rng, ws["today"])
        parts.append(f"due {phrase}")
        args["due"] = when.isoformat()
    if rng.random() < 0.25:
        n = rng.choice([1, 2, 3, 5, 8])
        parts.append(f"{n} points")
        args["points"] = n
    if rng.random() < 0.2:
        label = rng.choice(LABELS)
        parts.append(f"label {label}")
        args["labels"] = [label]
    if rng.random() < 0.2:
        parts.append(rng.choice(["in the current sprint", "add it to this sprint"]))
        args["sprint"] = "current"
    return ", ".join(parts), [call("create_issue", **args)], f"Created “{summary}”."


def g_comment(rng, ws, cur):
    key = cur if cur and rng.random() < 0.4 else rng.choice(ws["issues"])["key"]
    text = rng.choice(["looks good to ship", "can we split this into two?", "blocked on the API change", "I'll pick this up tomorrow", "needs a design review first", "fixed in the latest build"])
    ref = "this" if key == cur else key
    template = rng.choice(["comment on {r}: {t}", "add a comment to {r} saying {t}", "reply on {r}: {t}"])
    return template.format(r=ref, t=text), [call("comment", key=key, text=text)], "Commented."


def g_search(rng, ws, cur):
    options = [
        (["what's assigned to me?", "show my issues", "what am I working on", "my tasks"], {"assignee": "me"}),
        (["anything overdue?", "what's late", "show overdue work"], {"overdue": True}),
        (["show high priority bugs", "list urgent bugs"], {"priority": "high", "type": "bug"}),
        (["what's in review?", "show everything in review"], {"status": next((s for s in ws["statuses"] if "review" in s.lower() or s == "QA"), ws["statuses"][-2])}),
    ]
    person = rng.choice(ws["people"][1:] or ws["people"])
    options.append(([f"what is {person['name'].split()[0]} working on?", f"show @{person['handle']}'s issues"], {"assignee": person["handle"]}))
    topic = rng.choice(OBJECTS).split()[-1]
    options.append(([f"find issues about {topic}", f"search for {topic}"], {"text": topic}))
    phrases, args = rng.choice(options)
    return rng.choice(phrases), [call("search_issues", **args)], None


def g_summarize(rng, ws, cur):
    scope, phrases = rng.choice([("sprint", ["how's the sprint going?", "sprint status", "give me a standup summary", "are we on track?"]), ("mine", ["summarize my work", "what's on my plate?"]), ("project", ["give me a project overview", "how is the project doing overall?"])])
    return rng.choice(phrases), [call("summarize", scope=scope)], None


def g_draft(rng, ws, cur):
    kind = rng.choice(["retro", "release_notes", "status_update"])
    if kind == "retro":
        closed = [sp["name"] for sp in ws["sprints"] if sp["state"] == "closed"]
        if closed and rng.random() < 0.35:
            name = rng.choice(closed)
            text = rng.choice(["write the retro for {n}", "draft a retrospective for {n}", "put together the {n} retro"]).format(n=name)
            return text, [call("draft", kind="retro", sprint=name)], f"Wrote the {name} retro."
        text = rng.choice(["write the retro", "draft the sprint retro", "can you write up a retrospective for the last sprint", "make a retro page", "prepare the retro doc"])
        return text, [call("draft", kind="retro")], "Wrote the retro."
    if kind == "release_notes":
        version = f"{rng.randint(0, 3)}.{rng.randint(0, 12)}"
        if rng.random() < 0.4:
            return rng.choice(["write release notes for {v}", "draft the changelog for {v}", "release notes for v{v} please"]).format(v=version), [call("draft", kind="release_notes", release=version)], f"Drafted the {version} release notes."
        return rng.choice(["write the release notes", "draft release notes for the next release", "put together a changelog", "release notes please"]), [call("draft", kind="release_notes")], "Drafted the release notes."
    return rng.choice(["write a status update", "draft a weekly update for stakeholders", "put together a status update for the team", "prepare this week's update"]), [call("draft", kind="status_update")], "Wrote the status update."


def g_catch_up(rng, ws, cur):
    days = rng.choice([1, 7, 7, 7, 3, 14, 30])
    span = {1: rng.choice(["since yesterday", "today"]), 7: rng.choice(["this week", "", "lately"]), 3: "in the last 3 days", 14: "in the last 14 days", 30: "this month"}[days]
    if rng.random() < 0.55:
        use_cur = cur and rng.random() < 0.4
        key = cur if use_cur else rng.choice(ws["issues"])["key"]
        ref = rng.choice(["this", "this issue"]) if use_cur else key
        text = rng.choice(["catch me up on {r}", "what happened on {r} {s}", "what changed on {r} {s}", "anything new on {r}?", "what did I miss on {r}"]).format(r=ref, s=span).strip()
        days = 7 if text.startswith(("catch", "anything", "what did")) else days
        return text, [call("catch_up", key=key, days=days)], None
    text = rng.choice(["catch me up", "what happened {s}", "what did I miss {s}", "what's new {s}", "what changed {s}"]).format(s=span).strip()
    days = 7 if text == "catch me up" else days
    return text, [call("catch_up", days=days)], None


def g_sprint(rng, ws, cur):
    kind = rng.randrange(4)
    if kind == 0:
        weeks = rng.choice([1, 2, 3])
        name = rng.choice([None, "Polish", "Launch prep", "Bug bash"])
        text = "create a new sprint" + (f" called {name}" if name else "") + rng.choice(["", f" for {weeks} weeks"])
        return text, [call("create_sprint", name=name, weeks=weeks if "weeks" in text else None)], "Planned a new sprint."
    if kind == 1:
        points = rng.choice([10, 15, 20, 25, 30])
        return rng.choice(["plan the next sprint with {} points", "fill the next sprint, {} points max", "load the next sprint up to {} points"]).format(points), [call("plan_sprint", sprint="next", points=points)], "Planned the next sprint."
    if kind == 2:
        return rng.choice(["start the next sprint", "kick off the sprint", "begin the next sprint"]), [call("start_sprint", sprint="next")], "Started."
    nxt = rng.random() < 0.4
    return rng.choice(["complete the sprint", "close the sprint", "wrap up this sprint"]) + (" and move unfinished work to the next one" if nxt else ""), [call("complete_sprint", unfinished="next" if nxt else "backlog")], None


def g_page(rng, ws, cur):
    title = rng.choice(PAGE_TITLES)
    return rng.choice(["write a page called {}", "create a doc: {}", "new page for {}", "start a note about {}"]).format(title.lower() if rng.random() < 0.5 else title), [call("create_page", title=title)], f"Created {title}."


def g_archive(rng, ws, cur):
    keys = [i["key"] for i in rng.sample(ws["issues"], rng.choice([1, 2]))]
    return rng.choice(["archive {}", "remove {} from the board", "hide {}, it's old"]).format(" and ".join(keys)), [call("archive_issues", keys=keys)], None


def g_delete(rng, ws, cur):
    keys = [i["key"] for i in rng.sample(ws["issues"], rng.choice([1, 1, 2]))]
    return rng.choice(["delete {}", "get rid of {}", "trash {}", "remove {}, we won't do it"]).format(" and ".join(keys)), [call("delete_issues", keys=keys)], None


def g_clear(rng, ws, cur):
    """Starting fresh: the request that used to get "I didn't catch that"."""
    text = rng.choice([
        "delete everything", "clear the project", "wipe everything, I want to start fresh", "can you clear everything? delete all in this project i am gonna start fresh",
        "start over from scratch", "reset the whole project", "remove all the data in this project", "I want a clean slate, delete it all",
        "nuke everything", "empty the project",
    ])
    if rng.random() < 0.2:
        return "delete all the pages", [call("clear_project", parts=["pages"])], None
    return text, [call("clear_project")], None


def g_bulk(rng, ws, cur):
    """Many issues at once, by a filter query."""
    done = next((s for s in ws["statuses"] if s.lower() in ("done", "closed", "complete", "shipped")), ws["statuses"][-1])
    review = next((s for s in ws["statuses"] if "review" in s.lower()), ws["statuses"][1])
    who = rng.choice(ws["people"][1:] or ws["people"])["handle"]
    label = rng.choice(LABELS)
    kind = rng.randrange(7)
    if kind == 0:
        return f"move all bugs in {review.lower()} to {done.lower()}", [call("update_issues", query=f'type:bug status:"{review.lower()}"', status=done)], None
    if kind == 1:
        return "assign all unassigned bugs to me", [call("update_issues", query="type:bug is:unassigned", assignee="me")], None
    if kind == 2:
        return f"give everything labelled {label} to @{who}", [call("update_issues", query=f"label:{label}", assignee=who)], None
    if kind == 3:
        return "delete all done issues", [call("delete_issues", query="is:done")], None
    if kind == 4:
        return "archive everything that's finished", [call("archive_issues", query="is:done")], None
    if kind == 5:
        return "make all overdue issues highest priority", [call("update_issues", query="is:late", priority="highest")], None
    return "move my open issues to the next sprint", [call("update_issues", query="assignee:me is:open", sprint="next")], None


def g_restore(rng, ws, cur):
    if rng.random() < 0.5:
        key = rng.choice(ws["issues"])["key"]
        return rng.choice(["restore {}", "bring {} back", "undelete {}"]).format(key), [call("restore_from_trash", keys=[key])], None
    return rng.choice(["restore everything from the trash", "bring it all back", "undo the clear, restore everything"]), [call("restore_from_trash", all=True)], None


def g_details(rng, ws, cur):
    key = rng.choice(ws["issues"])["key"]
    return rng.choice(["tell me about {}", "what is {}?", "what's going on with {}", "give me the rundown on {}", "explain {}"]).format(key), [call("issue_details", key=key)], None


def g_link(rng, ws, cur):
    a, b = [i["key"] for i in rng.sample(ws["issues"], 2)]
    link, text = rng.choice([("blocks", "{} blocks {}"), ("is_blocked_by", "{} is blocked by {}"), ("duplicates", "{} is a duplicate of {}"), ("relates", "link {} to {}")])
    return text.format(a, b), [call("link_issues", key=a, link=link, other=b)], None


def g_search_pages(rng, ws, cur):
    topic = rng.choice(["onboarding", "deploys", "the release process", "on-call", "API naming", "code review"])
    return rng.choice(["what do our docs say about {}?", "find pages about {}", "search the handbook for {}", "is there a page on {}?"]).format(topic), [call("search_pages", text=topic)], None


def g_cant(rng, ws, cur):
    """Asked for something no tool does: say so plainly, never stay silent."""
    text, reply = rng.choice([
        ("email the team about the release", "I can't send emails. I can mention people in a comment so it reaches their inbox."),
        ("invite a new teammate", "Adding people is in Settings → People; I can't do that from chat yet."),
        ("delete this project permanently", "I can clear everything out (and you can undo it). To delete the project itself, use Settings → Project → Delete this project."),
        ("add a column called QA to the board", "Board columns are statuses, edited in Settings → Workflow."),
        ("open a pull request for the login fix", "I can't reach GitHub; I only work with this project's issues, sprints and pages."),
    ])
    return text, [], reply


def g_remove_part(rng, ws, cur):
    """Removing part of an issue changes it; it never deletes the issue."""
    key = rng.choice(ws["issues"])["key"]
    text, args = rng.choice([
        ("remove the label frontend from {}", {"remove_labels": ["frontend"]}),
        ("remove all labels from {}", {"remove_labels": ["*"]}),
        ("remove me from {}", {"assignee": "nobody"}),
        ("unassign {}", {"assignee": "nobody"}),
        ("remove the due date from {}", {"due": ""}),
        ("delete the description of {}", {"description": ""}),
        ("clear the points on {}", {"points": None}),
    ])
    return text.format(key), [call("update_issues", keys=[key], **args)], None


def g_fields(rng, ws, cur):
    a, b = [i["key"] for i in rng.sample(ws["issues"], 2)]
    text, args = rng.choice([
        ("push {}'s deadline by a week", {"due_shift_days": 7}),
        ("lower the priority of {}", {"priority": "lower"}),
        ("bump {} up a priority", {"priority": "higher"}),
        ("make {} a subtask of " + b, {"parent": b}),
        ("add {} to release 1.0", {"release": "1.0"}),
        ("add a note to {}: waiting on legal", {"append_description": "waiting on legal"}),
        ("I'll take {}", {"assignee": "me"}),
    ])
    return text.format(a), [call("update_issues", keys=[a], **args)], None


def g_issue_actions(rng, ws, cur):
    key = rng.choice(ws["issues"])["key"]
    hours = rng.choice(["2h", "30m", "1h 30m", "3h"])
    return rng.choice([
        (f"log {hours} on {key}", [call("log_work", key=key, time=hours)], None),
        (f"I spent {hours} on {key}", [call("log_work", key=key, time=hours)], None),
        (f"watch {key}", [call("watch_issue", key=key)], None),
        (f"stop watching {key}", [call("watch_issue", key=key, on=False)], None),
        (f"move {key} to the top of the backlog", [call("rank_issue", key=key, position="top")], None),
        (f"clone {key}", [call("clone_issue", key=key)], None),
        (f"find duplicates of {key}", [call("similar_issues", key=key)], None),
    ])


def g_sprint_edit(rng, ws, cur):
    goal = rng.choice(["ship sign-in", "fix the checkout bugs", "launch the beta"])
    return rng.choice([
        (f"set the sprint goal to {goal}", [call("update_sprint", sprint="current", goal=goal)], None),
        ("extend the sprint by 3 days", [call("update_sprint", sprint="current", extend_days=3)], None),
        ("rename the sprint to Beta push", [call("update_sprint", sprint="current", name="Beta push")], None),
        ("what's the velocity?", [call("summarize", scope="velocity")], None),
        ("what's on my plate today", [call("summarize", scope="today")], None),
        ("who's working on what?", [call("summarize", scope="people")], None),
        ("what should I work on next?", [call("summarize", scope="next")], None),
    ])


def g_release_goal(rng, ws, cur):
    version = rng.choice(["1.0", "2.1", "0.9 beta", "Spring launch"])
    return rng.choice([
        (f"create a release called {version}", [call("create_release", name=version)], None),
        (f"what's in the {version} release?", [call("summarize", scope="release", release=version)], None),
        ("create a goal: double weekly signups", [call("create_goal", title="Double weekly signups")], None),
        ("add a label called security", [call("create_label", name="security")], None),
        ("set a WIP limit of 3 on In progress", [call("set_wip_limit", status="In progress", limit=3)], None),
    ])


def g_pages_more(rng, ws, cur):
    title = rng.choice(ws["pages"]) if ws["pages"] else "How we work"
    return rng.choice([
        (f"summarise {title}", [call("read_page", title=title)], None),
        ("summarise this page", [call("read_page")], None),
        (f"add a section to {title} about code review", [call("update_page", title=title, heading="Code review", append="Every change gets one review before it merges.")], None),
        (f"rename {title} to Team handbook", [call("update_page", title=title, rename="Team handbook")], None),
        ("turn this page into tasks", [call("issues_from_page")], None),
        (f"open {title}", [call("navigate", page=title)], None),
    ])


def g_nav_more(rng, ws, cur):
    return rng.choice([
        ("open reports", [call("navigate", view="reports")], None),
        ("open my day", [call("navigate", view="my-day")], None),
        ("go to the calendar", [call("navigate", view="calendar")], None),
        ("open triage", [call("navigate", view="triage")], None),
        ("open the trash", [call("navigate", view="trash")], None),
        ("open settings for automations", [call("navigate", view="settings", section="automations")], None),
        ("take me to the workflow settings", [call("navigate", view="settings", section="workflow")], None),
    ])


def g_settings_only(rng, ws, cur):
    """Settings-only things: say where, never make an issue with those words."""
    return rng.choice([
        ("add a status called QA", [], "Statuses are edited in Settings → Workflow. Say “open settings for workflow” and I'll take you there."),
        ("invite priya to the project", [], "Adding people is in Settings → People. Say “open settings for people” and I'll take you there."),
        ("whenever a bug is created assign it to me", [], "Rules that run by themselves are set up in Settings → Automations."),
        ("empty the trash", [], "I don't delete anything for good. To empty the Trash now, use Settings → Trash."),
    ])


def g_compound(rng, ws, cur):
    first = rng.choice([g_move, g_assign, g_priority, g_create])(rng, ws, cur)
    second = rng.choice([g_assign, g_priority, g_due, g_theme])(rng, ws, cur)
    return f"{first[0]} and then {second[0][0].lower()}{second[0][1:]}", first[1] + second[1], None


def g_chat(rng, ws, cur):
    # Small models lose the habit of answering without a tool after fine-tuning
    # (arXiv, Oct 2026), so a fair share of examples need no tool at all.
    web = WEB
    text, reply = rng.choice([
        ("hi", "Hi! Tell me what to do: create, move or assign issues, plan sprints, write pages, or change how the app looks."),
        ("hello there", "Hello! What should we work on?"),
        ("thanks!", "You're welcome."),
        ("thank you, that's perfect", "Glad it helped."),
        ("ok cool", "Anything else?"),
        ("never mind", "No problem."),
        ("what can you do?", "I can create and update issues, one or many at once, plan and complete sprints, write and search pages, clean up or clear the project, and change the theme or text size."),
        ("how do I undo that?", "Press Undo under my answer, or ⌘Z anywhere in the app."),
        ("what does story points mean?", "Story points are a rough size for a piece of work, so a sprint can hold a sensible amount. Bigger number, bigger job."),
        ("what's a sprint?", "A sprint is a short, fixed stretch of time, often two weeks, with a set of issues the team aims to finish."),
        ("write me a poem", "I'm here to help with your work in Hermione: issues, sprints, pages and settings."),
        ("what's the weather today?", "I can't check the weather. I can help with issues, sprints and pages here." if not web else "WEB"),
        ("search the web for react tutorials", "I don't browse the web. I can find issues and pages in this project, though." if not web else "WEB"),
    ])
    if reply == "WEB":
        return g_web(rng, ws, cur, text)
    return text, [], reply


def g_clarify(rng, ws, cur):
    """Requests that can't be done safely without asking first."""
    if cur:
        return g_move(rng, ws, cur)
    person = rng.choice(ws["people"])
    text, reply = rng.choice([
        ("move it to done", "Which issue should I move to Done?"),
        ("assign this to " + person["name"].split()[0].lower(), f"Which issue should I assign to {person['name']}?"),
        ("delete everything", "I can't delete everything. Tell me which issues to archive and I'll ask you to confirm."),
        ("change the priority", "Which issue, and to what priority?"),
        ("make a page", "What should the page be called?"),
    ])
    return text, [], reply


# ------------------------------------------------- D1: messier, more real requests

STOP = {"the", "a", "an", "on", "for", "to", "of", "and", "in"}


def words_of(summary):
    return [w for w in summary.lower().replace(",", "").split() if w not in STOP and len(w) > 2]


def g_vague(rng, ws, cur):
    """An issue named by what it's about, not its key: "the Safari one"."""
    issue = rng.choice(ws["issues"])
    words = words_of(issue["summary"].split(" ", 1)[1] if " " in issue["summary"] else issue["summary"])
    if not words:
        return g_move(rng, ws, cur)
    word = rng.choice(words)
    matches = [i for i in ws["issues"] if word in words_of(i["summary"])]
    ref = rng.choice([f"the {word} one", f"the {word} issue", f"the {word} ticket", f"that {word} thing", f"the one about {word}"])
    kind = rng.randrange(3)
    if kind == 0:
        status = rng.choice(ws["statuses"])
        text, args, reply = f"move {ref} to {status.lower()}", {"status": status}, f"Moved {{k}} to {status}."
    elif kind == 1:
        person = rng.choice(ws["people"])
        text, args, reply = f"give {ref} to {person['name'].split()[0]}", {"assignee": person["handle"]}, "Assigned {k}."
    else:
        level, options = rng.choice(list(PRIORITY_WORDS.items()))
        text, args, reply = f"{ref} is {rng.choice(options)} now", {"priority": level}, f"{{k}} is now {level} priority."
    if len(matches) == 1:
        key = matches[0]["key"]
        return text, [call("update_issues", keys=[key], **args)], reply.format(k=key)
    # More than one fits: ask, naming them, rather than guess.
    listed = ", ".join(f"{i['key']} ({i['summary']})" for i in matches[:4])
    return text, [], f"A few issues match \"{word}\": {listed}. Which one?"


def g_follow_up(rng, ws, cur):
    """A second request about what the first one touched: "and make it urgent"."""
    issue = rng.choice(ws["issues"])
    key = issue["key"]
    status = rng.choice(ws["statuses"])
    first = (f"move {key} to {status.lower()}", f"Moved {key} to {status}.")
    history = [{"role": "user", "content": first[0]}, {"role": "assistant", "content": first[1]}]
    kind = rng.randrange(4)
    if kind == 0:
        level, options = rng.choice(list(PRIORITY_WORDS.items()))
        return history, rng.choice(["and make it {w}", "also make it {w}", "it's {w} too", "and set it to {w}"]).format(w=rng.choice(options)), [call("update_issues", keys=[key], priority=level)], f"{key} is now {level} priority."
    if kind == 1:
        person = rng.choice(ws["people"])
        return history, rng.choice(["and give it to {p}", "assign it to {p} as well", "{p} should own it"]).format(p=person["name"].split()[0]), [call("update_issues", keys=[key], assignee=person["handle"])], f"Assigned {key}."
    if kind == 2:
        phrase, when = due_phrase(rng, ws["today"])
        return history, rng.choice(["and it's due {d}", "make it due {d}", "it needs to be done {d}"]).format(d=phrase if phrase.startswith(("in ", "the ", "next")) else phrase), [call("update_issues", keys=[key], due=when.isoformat())], f"{key} is due {when.isoformat()}."
    note = rng.choice(["waiting on design", "blocked by the API change", "ready for review", "needs a second look"])
    return history, rng.choice(["and add a comment: {n}", "comment on it: {n}", "leave a note saying {n}"]).format(n=note), [call("comment", key=key, text=note)], f"Commented on {key}."


def g_correction(rng, ws, cur):
    """The person changes their mind: "no, Sam not Ben", "actually, In Review"."""
    if rng.random() < 0.5 and len(ws["people"]) > 1:
        wrong, right = rng.sample(ws["people"], 2)
        key = rng.choice(ws["issues"])["key"]
        history = [{"role": "user", "content": f"assign {key} to {wrong['name'].split()[0]}"}, {"role": "assistant", "content": f"Assigned {key}."}]
        text = rng.choice(["no, {r} not {w}", "sorry, I meant {r}", "actually give it to {r} instead", "wrong person, it's {r}"]).format(r=right["name"].split()[0], w=wrong["name"].split()[0])
        return history, text, [call("update_issues", keys=[key], assignee=right["handle"])], f"Assigned {key}."
    wrong, right = rng.sample(ws["statuses"], 2)
    key = rng.choice(ws["issues"])["key"]
    history = [{"role": "user", "content": f"move {key} to {wrong.lower()}"}, {"role": "assistant", "content": f"Moved {key} to {wrong}."}]
    text = rng.choice(["oops, I meant {r}", "no, {r}", "actually put it in {r}", "not {w}, {r}"]).format(r=right.lower(), w=wrong.lower())
    return history, text, [call("update_issues", keys=[key], status=right)], f"Moved {key} to {right}."


WEB_QUERIES = [
    ("what's new in react 19?", "what's new in React 19"),
    ("look up the stripe docs for refunds", "Stripe refunds API documentation"),
    ("find out how to set up github actions for pnpm", "GitHub Actions pnpm setup"),
    ("what's the latest version of node?", "latest Node.js LTS version"),
    ("search online for kanban wip limit best practices", "kanban WIP limit best practices"),
    ("google how to write a good bug report", "how to write a good bug report"),
    ("what's the weather today?", "weather today"),
    ("search the web for react tutorials", "React tutorials"),
    ("what is the tailwind css v4 config format?", "Tailwind CSS v4 configuration"),
]


def g_web(rng, ws, cur, text=None):
    """With --web, outside facts go to web_search, with no project details in the query."""
    pairs = [pair for pair in WEB_QUERIES if text is None or pair[0] == text]
    said, query = rng.choice(pairs)
    return said, [call("web_search", query=query)], ""


# ------------------------------------------- D2: research in several steps (--web)
# Search, read the best result, then answer from the page and name it, or make
# the project change the research was for. Pages and facts are made up with
# random values, so the model learns to copy from what it read, not to recall.

LIBS = ["React", "Svelte", "Vue", "Astro", "Remix", "Django", "Rails", "Laravel", "Tailwind CSS", "Vite"]
FEATURES = ["server components by default", "a new router", "faster builds", "built-in forms", "typed config files", "partial hydration", "a new test runner", "streaming responses"]
OLD = ["Node 18", "Internet Explorer", "the old config format", "Python 3.9", "class components", "the legacy plugin API"]
SITES = ["docs.{s}.dev", "{s}.dev/blog", "github.com/{s}/{s}/releases", "www.{s}.org/news"]
NOISE = ["stackoverflow.com/questions/{n}", "www.reddit.com/r/webdev/comments/{n}", "medium.com/@dev/{n}"]


def slug(name):
    return name.lower().replace(" ", "").replace(".", "")


def research(rng):
    lib = rng.choice(LIBS)
    version = f"{rng.randint(2, 9)}.{rng.randint(0, 9)}"
    feature, old = rng.choice(FEATURES), rng.choice(OLD)
    month = rng.choice(["January", "March", "May", "June", "September", "October", "November"])
    year = rng.choice([2025, 2026])
    asked, query = rng.choice([
        (f"what's new in {lib.lower()} {version}?", f"{lib} {version} release notes"),
        (f"look up what changed in {lib} {version}", f"{lib} {version} changes"),
        (f"search the web: does {lib} {version} still support {old.lower()}?", f"{lib} {version} {old} support"),
        (f"when did {lib} {version} come out?", f"{lib} {version} release date"),
    ])
    official = f"https://{rng.choice(SITES).format(s=slug(lib))}/{slug(lib)}-{version.replace('.', '-')}"
    noise = [f"https://{rng.choice(NOISE).format(n=rng.randint(10000, 99999))}" for _ in range(rng.randint(1, 2))]
    results = [(f"{lib} {version} released", official, f"{lib} {version} is out with {feature}.")] + [
        (f"Question about {lib} {version}", url, f"Has anyone tried {lib} {version} yet?") for url in noise
    ]
    rng.shuffle(results)
    listing = "\n\n".join(f"[{n + 1}] {title}\n{url}\n{snippet}" for n, (title, url, snippet) in enumerate(results))
    page = (f"{lib} {version}, released in {month} {year}. This release adds {feature} and drops support for {old}. "
            f"Upgrade with your package manager; see the migration guide for details.")
    host = official.split("/")[2]
    facts = {"feature": feature, "old": old, "when": f"{month} {year}", "lib": lib, "version": version}
    return asked, query, listing, official, page, host, facts


def g_web_research(rng, ws, cur):
    asked, query, listing, url, page, host, facts = research(rng)
    lib, version = facts["lib"], facts["version"]
    if "support" in asked:
        answer = f"No: {lib} {version} drops support for {facts['old']}. Source: {host}."
    elif "come out" in asked:
        answer = f"{lib} {version} came out in {facts['when']}. Source: {host}."
    else:
        answer = f"{lib} {version} adds {facts['feature']} and drops support for {facts['old']}. Source: {host}."
    target = None
    if rng.random() < 0.3:
        # Research for the work: put what was found on an issue.
        target = rng.choice(ws["issues"])["key"]
        asked = f"{asked.rstrip('?')} and note it on {target}"
    turns = [
        {"role": "assistant", "content": "", "tool_calls": [{"id": "call_0_0", "type": "function", "function": {"name": "web_search", "arguments": {"query": query}}}]},
        {"role": "tool", "tool_call_id": "call_0_0", "content": listing},
        {"role": "assistant", "content": "", "tool_calls": [{"id": "call_1_0", "type": "function", "function": {"name": "read_web_page", "arguments": {"url": url}}}]},
        {"role": "tool", "tool_call_id": "call_1_0", "content": page},
    ]
    # One row per step, so each is trained and scored: the search, the pick, the answer.
    step = rng.randrange(3)
    history = [{"role": "user", "content": asked}] + turns[: step * 2]
    calls_by_step = [[call("web_search", query=query)], [call("read_web_page", url=url)]]
    if step < 2:
        return ("WEB_STEP", history, calls_by_step[step], "")
    if target:
        return ("WEB_STEP", history, [call("comment", key=target, text=answer)], f"Noted on {target}. {answer}")
    return ("WEB_STEP", history, [], answer)


GENERATORS = [
    (g_move, 12), (g_assign, 9), (g_create, 16), (g_priority, 6), (g_due, 6), (g_points, 4), (g_sprint_move, 5),
    (g_comment, 5), (g_search, 9), (g_summarize, 5), (g_sprint, 6), (g_page, 4), (g_archive, 2),
    (g_theme, 3), (g_text, 3), (g_accent, 2), (g_density, 1), (g_navigate, 5), (g_compound, 6), (g_chat, 6), (g_clarify, 3),
    (g_vague, 7), (g_follow_up, 6), (g_correction, 4), (g_draft, 4), (g_catch_up, 4),
    (g_delete, 3), (g_clear, 3), (g_bulk, 6), (g_restore, 2), (g_details, 4), (g_link, 2), (g_search_pages, 3), (g_cant, 3),
    (g_remove_part, 4), (g_fields, 5), (g_issue_actions, 4), (g_sprint_edit, 4), (g_release_goal, 3), (g_pages_more, 4), (g_nav_more, 3), (g_settings_only, 3),
]
WEB = False


def example(rng):
    ws = make_workspace(rng)
    cur = rng.choice(ws["issues"])["key"] if rng.random() < 0.3 else None
    gen = rng.choices([g for g, _ in GENERATORS], weights=[w for _, w in GENERATORS])[0]
    out = gen(rng, ws, cur)
    assistant = {"role": "assistant", "content": ""}
    if out[0] == "WEB_STEP":
        # A research row: the user's request and the steps so far, as the app
        # sends them within one answer (model.ts), then the next step.
        _, turns, calls, reply = out
        turns = [dict(turns[0], content=casual(rng, turns[0]["content"]))] + turns[1:]
    else:
        # Multi-turn generators return (history, text, calls, reply): earlier turns
        # as the app sends them, plain text (packages/core/src/assistant/model.ts).
        history, (text, calls, reply) = (out[0], out[1:]) if len(out) == 4 else ([], out)
        turns = [*history, {"role": "user", "content": casual(rng, text)}]
    assistant["content"] = reply if not calls or reply and out[0] == "WEB_STEP" else ""
    if calls:
        assistant["tool_calls"] = [{"type": "function", "function": {"name": c["name"], "arguments": c["arguments"]}} for c in calls]
    return {
        "messages": [{"role": "system", "content": SYSTEM + context(ws, cur)}, *turns, assistant],
        "tools": TOOLS,
        "meta": {"generator": gen.__name__},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--count", type=int, default=30000)
    parser.add_argument("--out", default=str(HERE / "data"))
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--web", action="store_true", help="Train the 'Hermione AI + Web' model: adds web_search and read_web_page")
    args = parser.parse_args()
    global WEB, TOOLS
    if args.web:
        WEB = True
        TOOLS = TOOLS + WEB_TOOLS
        global SYSTEM
        SYSTEM = CATALOG["system"]["web"] + "\n" + CATALOG["system"]["rules"] + "\n\n"
        GENERATORS.append((g_web, 3))
        GENERATORS.append((g_web_research, 9))
    rng = random.Random(args.seed)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    rows = [example(rng) for _ in range(args.count)]
    known = {tool["function"]["name"] if "function" in tool else tool["name"] for tool in TOOLS}
    for row in rows:
        for tool_call in [c for m in row["messages"] for c in m.get("tool_calls", [])]:
            name = tool_call["function"]["name"]
            assert name in known, f"{row['meta']['generator']} calls {name}, which isn't in tools.json"
    n_val = max(200, args.count // 50)
    splits = {"test": rows[:n_val], "val": rows[n_val : 2 * n_val], "train": rows[2 * n_val :]}
    for name, items in splits.items():
        with open(out / f"{name}.jsonl", "w", encoding="utf-8") as handle:
            for item in items:
                handle.write(json.dumps(item, ensure_ascii=False) + "\n")
    counts = {}
    for row in rows:
        counts[row["meta"]["generator"]] = counts.get(row["meta"]["generator"], 0) + 1
    print(f"Wrote {len(splits['train'])} train, {len(splits['val'])} val, {len(splits['test'])} test to {out}")
    print("Mix:", ", ".join(f"{k[2:]} {v}" for k, v in sorted(counts.items(), key=lambda kv: -kv[1])))


if __name__ == "__main__":
    main()
