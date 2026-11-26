import "server-only";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { modelsDir } from "./local-store";

/**
 * Hermione's own models: downloaded once into the data folder and run with
 * llama.cpp's llama-server on 127.0.0.1. Nothing about your work leaves the Mac.
 */

export type ModelInfo = {
  id: string;
  name: string;
  detail: string;
  file: string;
  url: string;
  /** Bytes, for the progress bar before the server says. */
  size: number;
  /** Checked after download when known. */
  sha256?: string;
  /** The base model's licence, shown in Settings. */
  license: string;
};

// The fine-tuned Hermione model is published with a release; until then the
// preview is its Apache-2.0 base, which already calls tools well. Point
// HERMIONE_MODEL_URL at a release asset to try a newer build.
const releaseUrl = process.env.HERMIONE_MODEL_URL;

export const modelCatalog: ModelInfo[] = [
  releaseUrl
    ? {
        id: "hermione",
        name: "Hermione AI",
        detail: "Trained to run Hermione",
        file: path.basename(new URL(releaseUrl).pathname),
        url: releaseUrl,
        size: 1_300_000_000,
        sha256: process.env.HERMIONE_MODEL_SHA256,
        license: "Apache-2.0",
      }
    : {
        id: "hermione-preview",
        name: "Hermione AI preview",
        detail: "Qwen3.5 2B, 4-bit. Replaced by the trained Hermione model when it ships",
        file: "Qwen3.5-2B-Q4_K_M.gguf",
        url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf",
        size: 1_280_000_000,
        license: "Apache-2.0",
      },
];

export type ModelState = {
  model: ModelInfo;
  installed: boolean;
  download: { received: number; total: number; error?: string } | null;
  server: { running: boolean; url: string | null; error?: string };
  runtime: string | null;
};

type Runtime = { downloads: Map<string, { received: number; total: number; error?: string; done: boolean }>; child: ChildProcess | null; url: string | null; modelId: string | null; error?: string };

// One per server process, kept across hot reloads in development.
const g = globalThis as typeof globalThis & { __hermioneModels?: Runtime };
const rt: Runtime = (g.__hermioneModels ??= { downloads: new Map(), child: null, url: null, modelId: null });

const fileFor = (model: ModelInfo) => path.join(modelsDir, model.file);

export function findModel(id: string): ModelInfo {
  const model = modelCatalog.find((item) => item.id === id) ?? modelCatalog[0];
  return model;
}

/** llama-server from the app bundle, a setting, or Homebrew. */
export function findRuntime(): string | null {
  const candidates = [
    process.env.HERMIONE_LLAMA_SERVER,
    process.env.HERMIONE_RESOURCES && path.join(process.env.HERMIONE_RESOURCES, "llama", "llama-server"),
    "/opt/homebrew/bin/llama-server",
    "/usr/local/bin/llama-server",
  ];
  return candidates.find((file): file is string => Boolean(file && existsSync(/* turbopackIgnore: true */ file))) ?? null;
}

export async function modelState(id = modelCatalog[0].id): Promise<ModelState> {
  const model = findModel(id);
  const installed = Boolean(await stat(/* turbopackIgnore: true */ fileFor(model)).catch(() => null));
  const download = rt.downloads.get(model.id);
  return {
    model,
    installed,
    download: download && !download.done ? { received: download.received, total: download.total, error: download.error } : download?.error ? { received: 0, total: 0, error: download.error } : null,
    server: { running: Boolean(rt.child && rt.url && rt.modelId === model.id), url: rt.modelId === model.id ? rt.url : null, error: rt.error },
    runtime: findRuntime(),
  };
}

/** Start downloading in the background; poll modelState for progress. */
export async function startDownload(id: string): Promise<void> {
  const model = findModel(id);
  const current = rt.downloads.get(model.id);
  if (current && !current.done) return;
  const progress = { received: 0, total: model.size, done: false as boolean, error: undefined as string | undefined };
  rt.downloads.set(model.id, progress);
  void (async () => {
    const target = fileFor(model);
    const partial = `${target}.part`;
    try {
      await mkdir(/* turbopackIgnore: true */ modelsDir, { recursive: true });
      const response = await fetch(model.url, { redirect: "follow" });
      if (!response.ok || !response.body) throw new Error(`The download server answered ${response.status}.`);
      progress.total = Number(response.headers.get("content-length")) || model.size;
      const hash = createHash("sha256");
      const body = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
      body.on("data", (chunk: Buffer) => {
        progress.received += chunk.length;
        hash.update(chunk);
      });
      await pipeline(body, createWriteStream(/* turbopackIgnore: true */ partial));
      const digest = hash.digest("hex");
      if (model.sha256 && digest !== model.sha256.toLowerCase()) throw new Error("The download was damaged (checksum mismatch). Try again.");
      await rename(/* turbopackIgnore: true */ partial, /* turbopackIgnore: true */ target);
      progress.done = true;
    } catch (error) {
      progress.error = error instanceof Error ? error.message : "The download failed.";
      progress.done = true;
      await rm(/* turbopackIgnore: true */ partial, { force: true }).catch(() => {});
    }
  })();
}

export async function removeModel(id: string): Promise<void> {
  const model = findModel(id);
  if (rt.modelId === model.id) stopServer();
  await rm(/* turbopackIgnore: true */ fileFor(model), { force: true });
  rt.downloads.delete(model.id);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("No free port."))));
    });
  });
}

export function stopServer() {
  rt.child?.kill();
  rt.child = null;
  rt.url = null;
  rt.modelId = null;
}

/** The address of a running llama-server for this model, starting one if needed. */
export async function ensureServer(id = modelCatalog[0].id): Promise<string> {
  const model = findModel(id);
  if (rt.child && rt.url && rt.modelId === model.id && rt.child.exitCode === null) return rt.url;
  stopServer();
  const runtime = findRuntime();
  if (!runtime) throw new Error("Hermione AI needs llama.cpp. Install it with `brew install llama.cpp`, or use a build of Hermione that includes it.");
  const file = fileFor(model);
  if (!existsSync(/* turbopackIgnore: true */ file)) throw new Error("Download Hermione AI first, in Settings → Assistant.");
  const port = await freePort();
  rt.error = undefined;
  const child = spawn(/* turbopackIgnore: true */ runtime, ["-m", file, "--jinja", "--host", "127.0.0.1", "--port", String(port), "-c", "8192", "--no-webui"], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-2000);
  });
  child.on("exit", (code) => {
    if (rt.child === child) {
      rt.error = code ? `The model stopped (${code}). ${stderr.split("\n").filter(Boolean).slice(-1)[0] ?? ""}`.trim() : undefined;
      rt.child = null;
      rt.url = null;
      rt.modelId = null;
    }
  });
  rt.child = child;
  rt.modelId = model.id;
  const url = `http://127.0.0.1:${port}`;
  // Loading a 1–2 GB model takes a few seconds.
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(rt.error ?? "The model failed to start.");
    const healthy = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok).catch(() => false);
    if (healthy) {
      rt.url = url;
      return url;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stopServer();
  throw new Error("The model took too long to start.");
}

// Take the model down with the app. (Only "exit": a SIGINT listener would stop Node quitting.)
if (!(g as { __hermioneModelsExit?: boolean }).__hermioneModelsExit) {
  (g as { __hermioneModelsExit?: boolean }).__hermioneModelsExit = true;
  process.once("exit", () => rt.child?.kill());
}
