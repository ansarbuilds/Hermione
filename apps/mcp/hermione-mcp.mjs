#!/usr/bin/env node
// Hermione for AI apps: an MCP server over stdio (docs/guide/ai-apps.md).
//
// Claude Code, Delta, Antigravity, Cursor and other MCP clients start this
// script; it passes their tool calls to the Hermione desktop app over the
// socket in its data folder (apps/desktop/src-tauri/src/bridge.rs). The app
// does the work, so changes show in its window at once and Undo takes them
// back. Your AI app's own model does the thinking; nothing here calls a paid
// API. `hermione_ask` hands a request to Hermione's own assistant instead.
//
// No dependencies: Node 18 or later is enough.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const VERSION = "0.4.1";
const BUNDLE = "com.ansarbuilds.hermione";

export function socketPath(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.HERMIONE_BRIDGE_SOCKET) return env.HERMIONE_BRIDGE_SOCKET;
  if (env.HERMIONE_DATA_DIR) return path.join(env.HERMIONE_DATA_DIR, "bridge.sock");
  if (platform === "darwin") return path.join(home, "Library", "Application Support", BUNDLE, "bridge.sock");
  return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), BUNDLE, "bridge.sock");
}

const SOCKET = socketPath();
let client = "An AI app";

/** One request to the app, one JSON answer back. */
function send(request, timeout = 130_000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(SOCKET);
    let buffer = "";
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("Hermione didn't answer in time."));
    }, timeout);
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(`${JSON.stringify({ ...request, client })}\n`));
    socket.on("data", (chunk) => {
      buffer += chunk;
      const end = buffer.indexOf("\n");
      if (end < 0) return;
      clearTimeout(timer);
      socket.end();
      try {
        resolve(JSON.parse(buffer.slice(0, end)));
      } catch {
        reject(new Error("Hermione's answer wasn't readable."));
      }
    });
    socket.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

let launching = null;

/** Ask the app, opening it in the background first if it isn't running. */
async function request(body) {
  try {
    return await send(body);
  } catch (error) {
    if (!["ENOENT", "ECONNREFUSED"].includes(error.code)) throw error;
  }
  launching ??= launch().finally(() => (launching = null));
  await launching;
  return send(body);
}

async function launch() {
  if (process.platform === "darwin") {
    spawn("open", ["-g", "-b", BUNDLE], { stdio: "ignore", detached: true }).unref();
  } else {
    throw new Error("Hermione isn't running. Open it, then try again.");
  }
  for (let waited = 0; waited < 30_000; waited += 500) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (!existsSync(SOCKET)) continue;
    try {
      await send({ op: "projects" }, 20_000);
      return;
    } catch {
      // Still starting.
    }
  }
  throw new Error("Hermione didn't open. Is it installed in Applications?");
}

const project = { type: "string", description: "Project name, key (e.g. HER) or slug. Leave out for the project open last." };

const basics = [
  {
    name: "hermione_projects",
    description: "List the projects in Hermione (name, key, slug).",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "hermione_ask",
    description:
      "Ask Hermione's own assistant in plain words, e.g. 'what's due this week?' or 'move HER-4 to done'. It answers with Hermione's built-in engine or local model. Prefer the specific tools when you know what to change.",
    inputSchema: { type: "object", properties: { text: { type: "string", description: "The request, as you'd type it in Hermione's assistant" }, project }, required: ["text"] },
  },
];

/** Hermione's assistant tools as MCP tools, with a project and, where it asks first, a confirm flag. */
export function mcpTools(tools) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.confirm ? `${tool.description} Needs the person's OK: ask them first, then pass confirm: true.` : tool.description,
    inputSchema: {
      ...tool.parameters,
      properties: {
        ...tool.parameters.properties,
        project,
        ...(tool.confirm ? { confirm: { type: "boolean", description: "True once the person has agreed" } } : {}),
      },
    },
    annotations: { readOnlyHint: tool.kind === "read", destructiveHint: Boolean(tool.confirm) },
  }));
}

let known = null;

async function listTools() {
  try {
    const { tools } = await request({ op: "tools" });
    known = new Set(tools.map((tool) => tool.name));
    return [...basics, ...mcpTools(tools)];
  } catch {
    return basics;
  }
}

async function callTool(name, args = {}) {
  const { project: which, confirm, ...rest } = args;
  let answer;
  if (name === "hermione_projects") {
    const { projects } = await request({ op: "projects" });
    return { text: projects.map((item) => `${item.name} (${item.key}), slug ${item.slug}`).join("\n") || "No projects yet." };
  }
  if (name === "hermione_ask") answer = await request({ op: "ask", project: which, text: String(args.text ?? "") });
  else answer = await request({ op: "call", project: which, tool: name, args: rest, confirm: confirm === true });
  return answer;
}

// ------------------------------------------------------------------ MCP over stdio

const write = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

async function handle(message) {
  const { id, method, params } = message;
  if (id === undefined) return; // A notification.
  try {
    switch (method) {
      case "initialize":
        client = params?.clientInfo?.name ? String(params.clientInfo.name).slice(0, 40) : client;
        return write({
          id,
          result: {
            protocolVersion: params?.protocolVersion ?? "2025-06-18",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "hermione", version: VERSION },
            instructions:
              "Hermione is the person's local project tracker (issues, sprints, pages). Use these tools to look things up and make changes; they show in the Hermione app at once and can be undone there. Things that delete or archive need the person's OK first.",
          },
        });
      case "ping":
        return write({ id, result: {} });
      case "tools/list":
        return write({ id, result: { tools: await listTools() } });
      case "tools/call": {
        const name = params?.name;
        if (name !== "hermione_projects" && name !== "hermione_ask" && known && !known.has(name)) {
          return write({ id, result: { content: [{ type: "text", text: `There's no Hermione tool called “${name}”.` }], isError: true } });
        }
        const answer = await callTool(name, params?.arguments ?? {});
        return write({ id, result: { content: [{ type: "text", text: answer.text ?? "Done." }], isError: Boolean(answer.error) } });
      }
      default:
        return write({ id, error: { code: -32601, message: `Unknown method ${method}` } });
    }
  } catch (error) {
    if (method === "tools/call") {
      const text = ["ENOENT", "ECONNREFUSED"].includes(error.code)
        ? "Hermione isn't running and couldn't be opened."
        : error.code === "EINVAL"
          ? `The path to Hermione's socket is too long (${SOCKET}). Set HERMIONE_BRIDGE_SOCKET to a shorter one for both.`
          : error.message;
      return write({ id, result: { content: [{ type: "text", text }], isError: true } });
    }
    return write({ id, error: { code: -32603, message: error.message } });
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("hermione-mcp.mjs")) {
  const lines = readline.createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return write({ id: null, error: { code: -32700, message: "Parse error" } });
    }
    void handle(message);
  });
}
