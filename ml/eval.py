#!/usr/bin/env python3
"""
Score a model on held-out requests: did it call the right tools with the right arguments?

    # against a running server (llama-server, Ollama, vLLM: anything OpenAI-compatible)
    python3 eval.py --base-url http://127.0.0.1:8080 --model hermione --data data/test.jsonl

    # the pass mark for shipping, and a comparison with the base model's run
    python3 eval.py ... --report runs/trained.json --min-exact 0.9 --compare runs/base.json

Each row's last message is the answer wanted; everything before it (earlier
turns, research steps) is what the model sees. A row is right when the model
makes exactly the calls wanted, with the same arguments; for an answer from
research, the reply must also name the page it came from.

Reports exact match, tool match (right tools, any arguments) and accuracy per
kind of request. Exits 1 below --min-exact. Uses only the standard library.
"""
import argparse
import json
import re
import sys
import urllib.request
from collections import defaultdict


def normalise(calls):
    out = []
    for call in calls or []:
        fn = call.get("function", call)
        args = fn.get("arguments", {})
        if isinstance(args, str):
            try:
                args = json.loads(args or "{}")
            except json.JSONDecodeError:
                args = {"_unparsed": args}
        clean = {k: (sorted(v) if isinstance(v, list) and all(isinstance(x, str) for x in v) else v) for k, v in args.items()}
        if "keys" in clean:
            clean["keys"] = sorted(k.upper() for k in clean["keys"])
        if fn.get("name") == "comment":
            # What a comment says is free text: only where it goes is scored.
            clean.pop("text", None)
        out.append((fn.get("name"), json.dumps(clean, sort_keys=True)))
    return sorted(out)


def calls_in_text(content):
    """Calls written into the text instead of tool_calls, read the way the app reads them
    (callsInText in packages/core/src/assistant/model.ts): Hermes JSON or Qwen3.5 XML."""
    calls = []
    for inner in re.findall(r"<tool_call>([\s\S]*?)</tool_call>", content or ""):
        body = inner.strip()
        xml = re.match(r"^<function=([\w-]+)>([\s\S]*?)(?:</function>)?$", body)
        if xml:
            args = {}
            for key, value in re.findall(r"<parameter=([\w-]+)>\n?([\s\S]*?)\n?</parameter>", xml.group(2)):
                try:
                    args[key] = json.loads(value)
                except json.JSONDecodeError:
                    args[key] = value
            calls.append({"function": {"name": xml.group(1), "arguments": args}})
            continue
        try:
            found = json.loads(body)
        except json.JSONDecodeError:
            continue
        if isinstance(found, dict) and found.get("name"):
            calls.append({"function": {"name": found["name"], "arguments": found.get("arguments", {})}})
    return calls


def source_of(row):
    """The host of the page a research answer should name, if any."""
    for message in reversed(row["messages"][:-1]):
        for call in message.get("tool_calls") or []:
            if call["function"]["name"] == "read_web_page":
                args = call["function"]["arguments"]
                url = (json.loads(args) if isinstance(args, str) else args).get("url", "")
                return url.split("/")[2] if url.count("/") >= 2 else None
    return None


def ask(base, model, row):
    body = json.dumps({"model": model, "temperature": 0, "messages": row["messages"][:-1], "tools": row["tools"], "tool_choice": "auto",
                       # Same as the app (packages/core/src/assistant/model.ts): no thinking out loud,
                       # and a cap so a model that never stops can't run past the context.
                       "chat_template_kwargs": {"enable_thinking": False}, "max_tokens": 512}).encode()
    request = urllib.request.Request(f"{base.rstrip('/')}/v1/chat/completions", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read())["choices"][0]["message"]


def score(rows, answer):
    """`answer(row)` gives the model's message. Returns the report."""
    exact = tools = 0
    per = defaultdict(lambda: [0, 0])
    misses = []
    for row in rows:
        wanted = row["messages"][-1]
        want = normalise(wanted.get("tool_calls"))
        message = answer(row)
        got = normalise(message.get("tool_calls") or calls_in_text(message.get("content")))
        name = row.get("meta", {}).get("generator", "?")
        per[name][1] += 1
        right = want == got
        host = source_of(row)
        if right and host and not want:
            right = host in (message.get("content") or "")
        if [w[0] for w in want] == [g[0] for g in got]:
            tools += 1
        if right:
            exact += 1
            per[name][0] += 1
        elif len(misses) < 15:
            said = next((m["content"] for m in reversed(row["messages"]) if m["role"] == "user"), "")
            misses.append({"request": said, "want": want, "got": got, "reply": message.get("content")})
    n = max(len(rows), 1)
    return {
        "rows": len(rows),
        "exact": exact / n,
        "tools": tools / n,
        "per": {name: {"right": ok, "total": total} for name, (ok, total) in per.items()},
        "misses": misses,
    }


def show(report, compare=None):
    print(f"Exact match: {report['exact']:.1%}   Right tools: {report['tools']:.1%}   ({report['rows']} requests)")
    if compare:
        print(f"  vs the other run: exact {report['exact'] - compare['exact']:+.1%}, tools {report['tools'] - compare['tools']:+.1%}")
    for name, item in sorted(report["per"].items(), key=lambda kv: kv[1]["right"] / kv[1]["total"]):
        line = f"  {name:16} {item['right'] / item['total']:6.1%}  ({item['total']})"
        before = (compare or {}).get("per", {}).get(name)
        if before:
            line += f"   {item['right'] / item['total'] - before['right'] / before['total']:+.1%}"
        print(line)
    if report["misses"]:
        print("\nSome misses:")
    for miss in report["misses"]:
        print(f"- {miss['request']!r}\n    want {miss['want']}\n    got  {miss['got']}  {miss['reply'] or ''}")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--base-url", default="http://127.0.0.1:8080")
    p.add_argument("--model", default="hermione")
    p.add_argument("--data", default="data/test.jsonl")
    p.add_argument("--limit", type=int, default=500)
    p.add_argument("--report", help="Write the scores here as JSON")
    p.add_argument("--compare", help="A report from another run (the base model, the last release) to compare with")
    p.add_argument("--min-exact", type=float, default=0.0, help="Fail (exit 1) below this exact-match share, 0 to 1")
    args = p.parse_args()
    with open(args.data, encoding="utf-8") as handle:
        rows = [json.loads(line) for line in handle][: args.limit]
    report = score(rows, lambda row: ask(args.base_url, args.model, row))
    compare = None
    if args.compare:
        with open(args.compare, encoding="utf-8") as handle:
            compare = json.load(handle)
    show(report, compare)
    if args.report:
        with open(args.report, "w", encoding="utf-8") as handle:
            json.dump(report, handle, indent=2, ensure_ascii=False)
    if report["exact"] < args.min_exact:
        print(f"\nBelow the pass mark of {args.min_exact:.0%}.", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
