#!/usr/bin/env python3
"""
Score a model on held-out requests: did it call the right tools with the right arguments?

    # against a running server (llama-server, Ollama, vLLM: anything OpenAI-compatible)
    python3 eval.py --base-url http://127.0.0.1:8080 --model hermione --data data/test.jsonl

Reports exact match (all calls and arguments right), tool match (right tools,
any arguments), and per-tool accuracy. Uses only the standard library.
"""
import argparse
import json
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
        out.append((fn.get("name"), json.dumps(clean, sort_keys=True)))
    return sorted(out)


def ask(base, model, row):
    body = json.dumps({"model": model, "temperature": 0, "messages": row["messages"][:2], "tools": row["tools"], "tool_choice": "auto"}).encode()
    request = urllib.request.Request(f"{base.rstrip('/')}/v1/chat/completions", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read())["choices"][0]["message"]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base-url", default="http://127.0.0.1:8080")
    p.add_argument("--model", default="hermione")
    p.add_argument("--data", default="data/test.jsonl")
    p.add_argument("--limit", type=int, default=500)
    args = p.parse_args()
    rows = [json.loads(line) for line in open(args.data, encoding="utf-8")][: args.limit]
    exact = tools = 0
    per = defaultdict(lambda: [0, 0])
    misses = []
    for row in rows:
        want = normalise(row["messages"][2].get("tool_calls"))
        got = normalise(ask(args.base_url, args.model, row).get("tool_calls"))
        name = row.get("meta", {}).get("generator", "?")
        per[name][1] += 1
        if [w[0] for w in want] == [g[0] for g in got]:
            tools += 1
        if want == got:
            exact += 1
            per[name][0] += 1
        elif len(misses) < 15:
            misses.append((row["messages"][1]["content"], want, got))
    n = len(rows)
    print(f"Exact match: {exact / n:.1%}   Right tools: {tools / n:.1%}   ({n} requests)")
    for name, (ok, total) in sorted(per.items(), key=lambda kv: kv[1][0] / kv[1][1]):
        print(f"  {name:16} {ok / total:6.1%}  ({total})")
    print("\nSome misses:")
    for text, want, got in misses:
        print(f"- {text!r}\n    want {want}\n    got  {got}")


if __name__ == "__main__":
    main()
