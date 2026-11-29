import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { mcpTools, socketPath } from "./hermione-mcp.mjs";

// A stand-in for the desktop app's socket (apps/desktop/src-tauri/src/bridge.rs).
const dir = mkdtempSync(path.join(os.tmpdir(), "hmcp-"));
const seen = [];
const app = net.createServer((socket) => {
  readline.createInterface({ input: socket }).on("line", (line) => {
    const request = JSON.parse(line);
    seen.push(request);
    const answers = {
      projects: { projects: [{ slug: "hermione", name: "Hermione", key: "HER" }] },
      tools: { tools: [
        { name: "search_issues", description: "Find issues.", kind: "read", confirm: false, parameters: { type: "object", properties: { query: { type: "string" } } } },
        { name: "delete_issues", description: "Delete issues.", kind: "write", confirm: true, parameters: { type: "object", properties: { keys: { type: "array" } } } },
      ] },
      call: { text: `ran ${request.tool}` },
      ask: { text: "Two things are due." },
    };
    socket.write(`${JSON.stringify(answers[request.op])}\n`);
  });
});
let server;
let replies;
let next = 1;
const call = (method, params) => {
  const id = next++;
  server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  return new Promise((resolve) => replies.set(id, resolve));
};

before(async () => {
  await new Promise((resolve) => app.listen(path.join(dir, "bridge.sock"), resolve));
  server = spawn(process.execPath, [fileURLToPath(new URL("./hermione-mcp.mjs", import.meta.url))], { env: { ...process.env, HERMIONE_DATA_DIR: dir } });
  replies = new Map();
  readline.createInterface({ input: server.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    replies.get(message.id)?.(message);
  });
});
after(() => {
  server.kill();
  app.close();
  rmSync(dir, { recursive: true, force: true });
});

test("finds the socket in the app's folder", () => {
  assert.equal(socketPath({}, "darwin", "/Users/a"), "/Users/a/Library/Application Support/com.ansarbuilds.hermione/bridge.sock");
  assert.equal(socketPath({ HERMIONE_DATA_DIR: "/x" }, "darwin", "/Users/a"), "/x/bridge.sock");
});

test("Hermione's tools get a project, and a confirm flag where they ask first", () => {
  const [read, remove] = mcpTools([
    { name: "search_issues", description: "Find.", kind: "read", parameters: { type: "object", properties: {} } },
    { name: "delete_issues", description: "Delete.", kind: "write", confirm: true, parameters: { type: "object", properties: {} } },
  ]);
  assert.ok(read.inputSchema.properties.project);
  assert.equal(read.inputSchema.properties.confirm, undefined);
  assert.equal(read.annotations.readOnlyHint, true);
  assert.ok(remove.inputSchema.properties.confirm);
  assert.equal(remove.annotations.destructiveHint, true);
  assert.match(remove.description, /person's OK/);
});

test("speaks MCP to the client and passes calls to the app", async () => {
  const init = await call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "claude-code" }, capabilities: {} });
  assert.equal(init.result.serverInfo.name, "hermione");
  const listed = await call("tools/list", {});
  assert.deepEqual(listed.result.tools.map((tool) => tool.name), ["hermione_projects", "hermione_ask", "search_issues", "delete_issues"]);
  const found = await call("tools/call", { name: "search_issues", arguments: { query: "is:open", project: "HER" } });
  assert.equal(found.result.content[0].text, "ran search_issues");
  const sent = seen.at(-1);
  assert.deepEqual([sent.op, sent.tool, sent.project, sent.args, sent.confirm, sent.client], ["call", "search_issues", "HER", { query: "is:open" }, false, "claude-code"]);
  const asked = await call("tools/call", { name: "hermione_ask", arguments: { text: "what's due?" } });
  assert.equal(asked.result.content[0].text, "Two things are due.");
  const unknown = await call("tools/call", { name: "rm_rf", arguments: {} });
  assert.equal(unknown.result.isError, true);
  const missing = await call("nope", {});
  assert.equal(missing.error.code, -32601);
});
