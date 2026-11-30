#!/usr/bin/env python3
"""
Checks for the training kit, run in CI with no model and no downloads:

- every generated example is consistent: tools that exist, issue keys from
  the project shown, dates from today on, web searches with no project
  details, research steps that follow each other;
- the scorer gives a perfect model 100% and a silent one a fail.

    python3 -I ml/test_ml.py
"""
import json
import re
import subprocess
import sys
import tempfile
import threading
import unittest
from datetime import date
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import eval as scorer  # noqa: E402


def generate(out, *flags, count=4000):
    subprocess.run([sys.executable, "-I", str(HERE / "generate_dataset.py"), "--count", str(count), "--out", str(out), *flags], check=True, capture_output=True)
    rows = []
    for name in ("train", "val", "test"):
        rows += [json.loads(line) for line in (out / f"{name}.jsonl").read_text(encoding="utf-8").splitlines()]
    return rows


def calls_in(row):
    for message in row["messages"]:
        for call in message.get("tool_calls") or []:
            args = call["function"]["arguments"]
            yield message, call["function"]["name"], json.loads(args) if isinstance(args, str) else args


class Dataset(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.offline = generate(Path(cls.dir.name) / "offline")
        cls.web = generate(Path(cls.dir.name) / "web", "--web")

    @classmethod
    def tearDownClass(cls):
        cls.dir.cleanup()

    def test_tools_exist(self):
        for rows in (self.offline, self.web):
            for row in rows:
                known = {tool["function"]["name"] for tool in row["tools"]}
                for _, name, _ in calls_in(row):
                    self.assertIn(name, known, row["meta"])

    def test_keys_people_and_dates_come_from_the_project(self):
        for row in self.offline + self.web:
            system = row["messages"][0]["content"]
            keys = set(re.findall(r"^([A-Z]+-\d+) \|", system, re.M))
            handles = set(re.findall(r"@([a-z]+) \(", system)) | {"me", "nobody"}
            today = date.fromisoformat(re.search(r"Today: (\d{4}-\d\d-\d\d)", system).group(1))
            for _, name, args in calls_in(row):
                for key in args.get("keys", []) + ([args["key"]] if "key" in args else []):
                    self.assertIn(key, keys, (row["meta"], args))
                if "assignee" in args:
                    self.assertIn(args["assignee"], handles, (row["meta"], args))
                if args.get("due"):  # "" clears the date
                    self.assertGreaterEqual(date.fromisoformat(args["due"]), today, (row["meta"], args))

    def test_searches_keep_the_project_private(self):
        for row in self.web:
            system = row["messages"][0]["content"]
            project = re.search(r"Project: (.+?) \(key", system).group(1)
            people = re.findall(r"\(([A-Z][^)]+)\)", system.split("People: ", 1)[1].split("\n", 1)[0])
            for _, name, args in calls_in(row):
                if name == "web_search":
                    query = args["query"]
                    self.assertNotRegex(query, r"[A-Z]+-\d+", row["meta"])
                    self.assertNotIn(project.lower(), query.lower(), row["meta"])
                    for person in people:
                        self.assertNotIn(person.lower(), query.lower())

    def test_research_steps_follow_each_other(self):
        steps = [row for row in self.web if row["meta"]["generator"] == "g_web_research"]
        self.assertGreater(len(steps), 100)
        answered = 0
        for row in steps:
            messages = row["messages"]
            for at, message in enumerate(messages):
                if message["role"] == "tool":
                    asked = messages[at - 1]["tool_calls"][0]
                    self.assertEqual(message["tool_call_id"], asked["id"])
                if message.get("tool_calls") and message["tool_calls"][0]["function"]["name"] == "read_web_page":
                    url = message["tool_calls"][0]["function"]["arguments"]["url"]
                    self.assertIn(url, messages[at - 1]["content"], "reads a page the search found")
            last = messages[-1]
            if not last.get("tool_calls"):
                answered += 1
                self.assertIn(scorer.source_of(row), last["content"], "names its source")
        self.assertGreater(answered, 20)

    def test_the_tools_shown_are_what_the_app_would_show(self):
        catalog = json.loads((HERE / "tools.json").read_text(encoding="utf-8"))
        everything = len(json.dumps(catalog["tools"]))
        sizes = []
        for row in self.offline + self.web:
            shown = {tool.get("function", tool)["name"] for tool in row["tools"]}
            self.assertTrue(set(catalog["core"]) <= shown, row["meta"])
            for _, name, _ in calls_in(row):
                self.assertIn(name, shown, row["meta"])
            sizes.append(len(json.dumps([t for t in row["tools"] if t.get("function", t)["name"] in catalog["kinds"]])))
        self.assertLess(sum(sizes) / len(sizes), everything / 2, "a much shorter tool list than the whole catalog")

    def test_every_tool_can_be_shown(self):
        catalog = json.loads((HERE / "tools.json").read_text(encoding="utf-8"))
        grouped = set(catalog["core"]).union(*(group["tools"] for group in catalog["groups"]))
        self.assertEqual(grouped, set(catalog["kinds"]))

    def test_the_harder_requests_are_there(self):
        kinds = {row["meta"]["generator"] for row in self.offline}
        for kind in ("g_vague", "g_follow_up", "g_correction", "g_clarify", "g_chat"):
            self.assertIn(kind, kinds)
        multi = [row for row in self.offline if sum(m["role"] == "user" for m in row["messages"]) > 1]
        self.assertGreater(len(multi), 100)

    def test_every_tool_is_taught(self):
        """A tool the data never calls is a tool the model never learns."""
        taught = {name for row in self.offline for _, name, _ in calls_in(row)}
        for tool in self.offline[0]["tools"]:
            name = tool["function"]["name"] if "function" in tool else tool["name"]
            self.assertIn(name, taught)

    def test_looking_first_steps_follow_each_other(self):
        """Read-tool rows: each result answers the call before it, and the model then answers or acts."""
        steps = [row for row in self.offline if row["meta"]["generator"] == "g_read_then"]
        self.assertGreater(len(steps), 60)
        finished = 0
        for row in steps:
            messages = row["messages"]
            for at, message in enumerate(messages):
                if message["role"] == "tool":
                    self.assertEqual(message["tool_call_id"], messages[at - 1]["tool_calls"][0]["id"])
            finished += messages[-2]["role"] == "tool"
        self.assertGreater(finished, 20)


class Scorer(unittest.TestCase):
    def test_a_perfect_model_scores_100_and_a_silent_one_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / "data"
            rows = generate(data, "--web", count=600)
            gold = {json.dumps(row["messages"][:-1], sort_keys=True): row["messages"][-1] for row in rows}
            mode = {"perfect": True}

            class Model(BaseHTTPRequestHandler):
                def do_POST(self):
                    body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                    wanted = gold.get(json.dumps(body["messages"], sort_keys=True), {})
                    message = wanted if mode["perfect"] else {"role": "assistant", "content": "Sorry."}
                    out = json.dumps({"choices": [{"message": message}]}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(out)

                def log_message(self, *args):
                    pass

            server = HTTPServer(("127.0.0.1", 0), Model)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f"http://127.0.0.1:{server.server_port}"
            run = lambda *extra: subprocess.run([sys.executable, "-I", str(HERE / "eval.py"), "--base-url", base, "--data", str(data / "test.jsonl"), *extra], capture_output=True, text=True)
            good = run("--min-exact", "0.99", "--report", str(Path(tmp) / "good.json"))
            self.assertEqual(good.returncode, 0, good.stdout + good.stderr)
            self.assertIn("Exact match: 100.0%", good.stdout)
            mode["perfect"] = False
            bad = run("--min-exact", "0.5", "--compare", str(Path(tmp) / "good.json"))
            self.assertEqual(bad.returncode, 1, bad.stdout)
            self.assertIn("vs the other run", bad.stdout)
            server.shutdown()
            server.server_close()

    def test_calls_written_as_text_are_scored_like_the_app_reads_them(self):
        calls_in_text = scorer.calls_in_text
        assert calls_in_text('<tool_call>\n{"name": "navigate", "arguments": {"to": "board"}}\n</tool_call>') == [{"function": {"name": "navigate", "arguments": {"to": "board"}}}]
        xml = calls_in_text("<tool_call>\n<function=comment>\n<parameter=keys>\n[\"PAY-1\"]\n</parameter>\n<parameter=text>\nok\n</parameter>\n</function>\n</tool_call>")
        assert xml == [{"function": {"name": "comment", "arguments": {"keys": ["PAY-1"], "text": "ok"}}}]
        assert calls_in_text("</tool_call>\n\n</tool_call>") == []


if __name__ == "__main__":
    unittest.main(verbosity=1)
