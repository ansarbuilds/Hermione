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
    return {"name": name, "key": key, "people": people, "me": people[0], "statuses": statuses, "sprints": sprints, "issues": issues, "today": today}


def context(ws, current=None):
    lines = [
        f"Project: {ws['name']} (key {ws['key']}). Today: {ws['today'].isoformat()}.",
        f"You are helping @{ws['me']['handle']}." + (f" The open issue is {current}." if current else ""),
        f"Statuses: {', '.join(ws['statuses'])}.",
        "People: " + ", ".join(f"@{p['handle']} ({p['name']})" for p in ws["people"]) + ".",
        "Sprints: " + (", ".join(f"{s['name']} [{s['state']}]" for s in ws["sprints"]) or "none") + ".",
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
    choice = rng.randrange(5)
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
    return rng.choice(["archive {}", "get rid of {}", "remove {} from the board"]).format(" and ".join(keys)), [call("archive_issues", keys=keys)], None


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
        ("what can you do?", "I can create and update issues, plan and complete sprints, write pages, find work, and change the theme or text size."),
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


GENERATORS = [
    (g_move, 12), (g_assign, 9), (g_create, 16), (g_priority, 6), (g_due, 6), (g_points, 4), (g_sprint_move, 5),
    (g_comment, 5), (g_search, 9), (g_summarize, 5), (g_sprint, 6), (g_page, 4), (g_archive, 2),
    (g_theme, 3), (g_text, 3), (g_accent, 2), (g_density, 1), (g_navigate, 5), (g_compound, 6), (g_chat, 6), (g_clarify, 3),
]
WEB = False


def example(rng):
    ws = make_workspace(rng)
    cur = rng.choice(ws["issues"])["key"] if rng.random() < 0.3 else None
    gen = rng.choices([g for g, _ in GENERATORS], weights=[w for _, w in GENERATORS])[0]
    text, calls, reply = gen(rng, ws, cur)
    user = casual(rng, text)
    assistant = {"role": "assistant", "content": reply if not calls else ""}
    if calls:
        assistant["tool_calls"] = [{"type": "function", "function": {"name": c["name"], "arguments": c["arguments"]}} for c in calls]
    return {
        "messages": [{"role": "system", "content": SYSTEM + context(ws, cur)}, {"role": "user", "content": user}, assistant],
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
        GENERATORS.append((g_web, 6))
    rng = random.Random(args.seed)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    rows = [example(rng) for _ in range(args.count)]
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
