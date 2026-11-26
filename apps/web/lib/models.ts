import "server-only";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { totalmem } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { readSignedManifest, type ModelInfo } from "./manifest";
import { modelsDir } from "./local-store";

/**
 * Hermione's own models: listed in a signed manifest, downloaded (resumably)
 * into the data folder, and run with llama.cpp's llama-server on 127.0.0.1.
 * Nothing about your work leaves the Mac.
 */

// Used when the published manifest can't be reached (first run offline, or a
// private repository). The trained Hermione models replace the preview when
// they're published in the manifest.
const builtIn: ModelInfo[] = [
  {
    id: "hermione-preview-2b",
    name: "Hermione AI preview",
    detail: "Qwen3.5 2B, 4-bit. Until the trained Hermione model ships",
    kind: "ai",
    file: "Qwen3.5-2B-Q4_K_M.gguf",
    url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf",
    size: 1_280_000_000,
    license: "Apache-2.0",
    minMemoryGb: 8,
    recommended: true,
  },
];

function envModel(): ModelInfo | null {
  const url = process.env.HERMIONE_MODEL_URL;
  if (!url) return null;
  return {
    id: "hermione",
    name: "Hermione AI",
    detail: "Trained to run Hermione",
    kind: "ai",
    file: path.basename(new URL(url).pathname),
    url,
    size: Number(process.env.HERMIONE_MODEL_SIZE) || 1_300_000_000,
    sha256: process.env.HERMIONE_MODEL_SHA256,
    license: "Apache-2.0",
    minMemoryGb: 8,
    recommended: true,
  };
}

export const manifestUrl = process.env.HERMIONE_MODELS_URL ?? "https://github.com/ansarbuilds/Hermione/releases/latest/download/models.json";

type Download = { received: number; total: number; error?: string; done: boolean; paused?: boolean; controller?: AbortController };
type Runtime = {
  downloads: Map<string, Download>;
  child: ChildProcess | null;
  url: string | null;
  modelId: string | null;
  error?: string;
  manifest?: { models: ModelInfo[]; checkedAt: number; source: "published" | "cached" | "built-in" };
};

// One per server process, kept across hot reloads in development.
const g = globalThis as typeof globalThis & { __hermioneModels?: Runtime; __hermioneModelsExit?: boolean };
const rt: Runtime = (g.__hermioneModels ??= { downloads: new Map(), child: null, url: null, modelId: null });

const fileFor = (model: ModelInfo) => path.join(modelsDir, path.basename(model.file));
const manifestCache = () => path.join(modelsDir, "manifest.json");

/** The model list: the published manifest (checked daily), else the last good copy, else built in. */
export async function catalog(force = false): Promise<{ models: ModelInfo[]; source: "published" | "cached" | "built-in" }> {
  const extra = envModel();
  const withEnv = (models: ModelInfo[]) => (extra ? [extra, ...models.filter((model) => model.id !== extra.id)] : models);
  if (rt.manifest && !force && Date.now() - rt.manifest.checkedAt < 86_400_000) return { models: withEnv(rt.manifest.models), source: rt.manifest.source };
  let found: Runtime["manifest"] | undefined;
  try {
    const response = await fetch(manifestUrl, { signal: AbortSignal.timeout(6000), redirect: "follow" });
    if (response.ok) {
      const text = await response.text();
      const manifest = readSignedManifest(text);
      if (manifest) {
        found = { models: manifest.models, checkedAt: Date.now(), source: "published" };
        await mkdir(/* turbopackIgnore: true */ modelsDir, { recursive: true });
        await writeFile(/* turbopackIgnore: true */ manifestCache(), text);
      }
    }
  } catch {
    // Offline or not published yet.
  }
  if (!found) {
    const cached = readSignedManifest(await readFile(/* turbopackIgnore: true */ manifestCache(), "utf8").catch(() => ""));
    found = cached ? { models: cached.models, checkedAt: Date.now(), source: "cached" } : { models: builtIn, checkedAt: Date.now(), source: "built-in" };
  }
  rt.manifest = found;
  return { models: withEnv(found.models), source: found.source };
}

export async function findModel(id?: string): Promise<ModelInfo> {
  const { models } = await catalog();
  const memory = totalmem() / 1e9;
  return (
    models.find((item) => item.id === id) ??
    models.find((item) => item.recommended && item.minMemoryGb <= memory) ??
    models.find((item) => item.minMemoryGb <= memory) ??
    models[0]
  );
}

/** llama-server from the app bundle, a setting, or Homebrew. */
export function findRuntime(): { path: string; source: "bundled" | "custom" | "homebrew" } | null {
  const bundled = process.env.HERMIONE_RESOURCES && path.join(process.env.HERMIONE_RESOURCES, "llama", "llama-server");
  const candidates: [string | undefined, "bundled" | "custom" | "homebrew"][] = [
    [process.env.HERMIONE_LLAMA_SERVER, "custom"],
    [bundled || undefined, "bundled"],
    ["/opt/homebrew/bin/llama-server", "homebrew"],
    ["/usr/local/bin/llama-server", "homebrew"],
  ];
  for (const [file, source] of candidates) if (file && existsSync(/* turbopackIgnore: true */ file)) return { path: file, source };
  return null;
}

export type { ModelInfo };

export type ModelEntry = {
  model: ModelInfo;
  installed: boolean;
  /** This Mac has enough memory. */
  fits: boolean;
  download: { received: number; total: number; paused: boolean; error?: string } | null;
};

export type ModelsView = {
  models: ModelEntry[];
  source: "published" | "cached" | "built-in";
  memoryGb: number;
  freeDiskGb: number | null;
  runtime: { source: "bundled" | "custom" | "homebrew" } | null;
  server: { running: boolean; modelId: string | null; memoryMb: number | null; error?: string };
  /** Why models can't run here at all (a browser tab), shown instead of the list. */
  unavailable?: string;
};

export async function modelsView(): Promise<ModelsView> {
  const { models, source } = await catalog();
  const memoryGb = totalmem() / 1e9;
  const entries = await Promise.all(
    models.map(async (model): Promise<ModelEntry> => {
      const installed = Boolean(await stat(/* turbopackIgnore: true */ fileFor(model)).catch(() => null));
      const download = rt.downloads.get(model.id);
      const partSize = installed ? 0 : ((await stat(/* turbopackIgnore: true */ `${fileFor(model)}.part`).catch(() => null))?.size ?? 0);
      return {
        model,
        installed,
        fits: model.minMemoryGb <= memoryGb + 0.5,
        download:
          download && (!download.done || download.error || download.paused)
            ? { received: download.received, total: download.total, paused: Boolean(download.paused), error: download.error }
            : partSize
              ? { received: partSize, total: model.size, paused: true }
              : null,
      };
    }),
  );
  const runtime = findRuntime();
  return {
    models: entries,
    source,
    memoryGb: Math.round(memoryGb),
    freeDiskGb: await freeDisk(),
    runtime: runtime ? { source: runtime.source } : null,
    server: { running: Boolean(rt.child && rt.url), modelId: rt.modelId, memoryMb: await serverMemory(), error: rt.error },
  };
}

async function freeDisk(): Promise<number | null> {
  try {
    await mkdir(/* turbopackIgnore: true */ modelsDir, { recursive: true });
    const info = await statfs(/* turbopackIgnore: true */ modelsDir);
    return Math.round(((info.bavail * info.bsize) / 1e9) * 10) / 10;
  } catch {
    return null;
  }
}

async function serverMemory(): Promise<number | null> {
  const pid = rt.child?.pid;
  if (!pid || rt.child?.exitCode !== null) return null;
  try {
    const { stdout } = await promisify(execFile)("ps", ["-o", "rss=", "-p", String(pid)]);
    const kb = Number(stdout.trim());
    return kb ? Math.round(kb / 1024) : null;
  } catch {
    return null;
  }
}

/**
 * Start or resume a download in the background; poll modelsView for progress.
 * A partial file is kept on pause or failure and continued with an HTTP range.
 */
export async function startDownload(id: string): Promise<void> {
  const model = await findModel(id);
  if (model.id !== id) throw new Error("That model isn't in the list any more.");
  const current = rt.downloads.get(model.id);
  if (current && !current.done) return;
  const memory = totalmem() / 1e9;
  if (model.minMemoryGb > memory + 0.5) throw new Error(`${model.name} needs ${model.minMemoryGb} GB of memory; this Mac has ${Math.round(memory)} GB.`);
  const target = fileFor(model);
  const partial = `${target}.part`;
  await mkdir(/* turbopackIgnore: true */ modelsDir, { recursive: true });
  const already = (await stat(/* turbopackIgnore: true */ partial).catch(() => null))?.size ?? 0;
  const free = await freeDisk();
  const needGb = (model.size - already) / 1e9 + 0.5;
  if (free !== null && free < needGb) throw new Error(`Not enough free space: ${model.name} needs about ${needGb.toFixed(1)} GB and ${free} GB is free.`);

  const controller = new AbortController();
  const progress: Download = { received: already, total: model.size, done: false, controller };
  rt.downloads.set(model.id, progress);
  void (async () => {
    try {
      // Hash what's already there, then carry on from where it stopped.
      const hash = createHash("sha256");
      if (already) for await (const chunk of createReadStream(/* turbopackIgnore: true */ partial)) hash.update(chunk as Buffer);
      const response = await fetch(model.url, { redirect: "follow", signal: controller.signal, headers: already ? { Range: `bytes=${already}-` } : {} });
      if (!response.ok || !response.body) throw new Error(`The download server answered ${response.status}.`);
      const resumed = response.status === 206;
      // The server ignored the range: start over with a fresh hash.
      if (!resumed && already) progress.received = 0;
      const digest = resumed || !already ? hash : createHash("sha256");
      const length = Number(response.headers.get("content-length")) || 0;
      progress.total = length ? length + (resumed ? already : 0) : model.size;
      const body = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
      body.on("data", (chunk: Buffer) => {
        progress.received += chunk.length;
        digest.update(chunk);
      });
      await pipeline(body, createWriteStream(/* turbopackIgnore: true */ partial, { flags: resumed ? "a" : "w" }), { signal: controller.signal });
      const sum = digest.digest("hex");
      if (model.sha256 && sum !== model.sha256.toLowerCase()) {
        await rm(/* turbopackIgnore: true */ partial, { force: true });
        throw new Error("The download was damaged (checksum mismatch). Try again.");
      }
      await rename(/* turbopackIgnore: true */ partial, /* turbopackIgnore: true */ target);
      progress.done = true;
      rt.downloads.delete(model.id);
    } catch (error) {
      progress.done = true;
      if (progress.paused) return;
      progress.error = (error as Error)?.name === "AbortError" ? "Download cancelled." : error instanceof Error ? error.message : "The download failed.";
    }
  })();
}

/** Stop for now; the partial file stays so Download continues from there. */
export function pauseDownload(id: string) {
  const download = rt.downloads.get(id);
  if (!download || download.done) return;
  download.paused = true;
  download.controller?.abort();
}

export async function cancelDownload(id: string) {
  const model = await findModel(id);
  const download = rt.downloads.get(id);
  download?.controller?.abort();
  rt.downloads.delete(id);
  await rm(/* turbopackIgnore: true */ `${fileFor(model)}.part`, { force: true });
}

export async function removeModel(id: string): Promise<void> {
  const model = await findModel(id);
  if (rt.modelId === model.id) stopServer();
  await rm(/* turbopackIgnore: true */ fileFor(model), { force: true });
  await rm(/* turbopackIgnore: true */ `${fileFor(model)}.part`, { force: true });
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
export async function ensureServer(id?: string): Promise<string> {
  const model = await findModel(id);
  if (rt.child && rt.url && rt.modelId === model.id && rt.child.exitCode === null) return rt.url;
  stopServer();
  const runtime = findRuntime();
  if (!runtime) throw new Error("This build of Hermione doesn't include the model runtime. Install it with `brew install llama.cpp`, or update Hermione.");
  const file = fileFor(model);
  if (!existsSync(/* turbopackIgnore: true */ file)) throw new Error(`Download ${model.name} first, in Settings → Assistant.`);
  const port = await freePort();
  rt.error = undefined;
  const child = spawn(/* turbopackIgnore: true */ runtime.path, ["-m", file, "--jinja", "--host", "127.0.0.1", "--port", String(port), "-c", "8192", "--no-webui"], {
    stdio: ["ignore", "ignore", "pipe"],
    // The bundled dylibs sit next to the binary.
    cwd: path.dirname(runtime.path),
  });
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
    const healthy = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) })
      .then((r) => r.ok)
      .catch(() => false);
    if (healthy) {
      rt.url = url;
      return url;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stopServer();
  throw new Error("The model took too long to start.");
}

// Take the model down with the app. (Only "exit": a SIGINT listener would stop
// Node quitting. The desktop app also stops the whole process group.)
if (!g.__hermioneModelsExit) {
  g.__hermioneModelsExit = true;
  process.once("exit", () => rt.child?.kill());
}
