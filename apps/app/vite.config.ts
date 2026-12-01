import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The Vite app reuses apps/web's components and actions unchanged. Next.js
// modules are swapped for small stand-ins (src/shims), and the Node data
// layer for the same library on browser storage (src/data.ts). Actions that
// truly need Node (the model server, file dialogs, diagnostics) become stubs
// that say so, until later B8 slices move them to Rust.

const web = path.resolve(__dirname, "../web");
const shims = path.resolve(__dirname, "src/shims");

/** Vite gives module ids with forward slashes on every system; Windows drive letters may differ in case. */
const toPosix = (file: string) => {
  const posix = file.split(path.sep).join("/");
  return process.platform === "win32" ? posix.toLowerCase() : posix;
};
const webPosix = toPosix(web);

/** Modules from apps/web that only work in Node. Their exports become "not here yet" stubs. */
const nodeOnly: string[] = [];

/** apps/web files replaced by Vite-app versions with the same exports, however they are imported. */
const replaced: Record<string, string> = {
  "lib/local-store.ts": path.resolve(__dirname, "src/data.ts"),
  "lib/commit.ts": path.resolve(__dirname, "src/commit.ts"),
  "lib/workspace.ts": path.join(shims, "workspace.ts"),
  "components/revision-watcher.tsx": path.join(shims, "revision-watcher.tsx"),
  "lib/assistant.ts": path.resolve(__dirname, "src/assistant.ts"),
  "app/plan-actions.ts": path.join(shims, "plan-actions.ts"),
  "lib/models.ts": path.resolve(__dirname, "src/models.ts"),
  "app/desktop-actions.ts": path.join(shims, "desktop-actions.ts"),
  "app/palette-actions.ts": path.join(shims, "palette-actions.ts"),
  "components/file-links.tsx": path.join(shims, "file-links.tsx"),
  "lib/update-check.ts": path.join(shims, "update-check.ts"),
  "lib/diagnostics.ts": path.join(shims, "diagnostics.ts"),
  "app/diagnostics-actions.ts": path.join(shims, "diagnostics-actions.ts"),
};

function swapWebModules(): Plugin {
  const prefix = "\0node-only:";
  return {
    name: "hermione-swap-web-modules",
    enforce: "pre",
    async resolveId(id, importer, options) {
      if (id.startsWith("\0") || !importer) return null;
      const resolved = await this.resolve(id, importer, { ...options, skipSelf: true });
      const file = resolved ? toPosix(resolved.id.split("?")[0]!) : "";
      if (!file.startsWith(`${webPosix}/`)) return null;
      const rel = file.slice(webPosix.length + 1);
      if (replaced[rel]) return replaced[rel];
      if (nodeOnly.includes(rel.replace(/\.tsx?$/, ""))) return prefix + rel;
      return null;
    },
    load(id) {
      if (!id.startsWith(prefix)) return null;
      const rel = id.slice(prefix.length);
      const source = readFileSync(path.join(web, rel), "utf8");
      const names = new Set<string>();
      for (const match of source.matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)) names.add(match[1]!);
      const stubs = [...names].map(
        (name) => `export async function ${name}() { return { ok: false, error: "This part of Hermione isn't in the new app yet." }; }`,
      );
      return `// Stub for ${rel}: needs Node, not available in the Vite app yet.\n${stubs.join("\n")}\n`;
    },
  };
}

/** Wrap each export of a "use server" module so a redirect() at its end behaves as in Next.js. */
function serverActions(): Plugin {
  const navigation = path.join(shims, "navigation.ts");
  return {
    name: "hermione-server-actions",
    transform(code, id) {
      if (!/^\s*["']use server["']/.test(code) || id.includes("/node_modules/")) return null;
      const names = [...code.matchAll(/^export async function (\w+)/gm)].map((match) => match[1]!);
      if (!names.length) return null;
      const body = code.replace(/^export async function (\w+)/gm, "async function $1");
      const wrapped = names.map((name) => `const __action_${name} = __serverAction(${name});`).join("\n");
      const exports = `export { ${names.map((name) => `__action_${name} as ${name}`).join(", ")} };`;
      return { code: `${body}\nimport { serverAction as __serverAction } from ${JSON.stringify(navigation)};\n${wrapped}\n${exports}\n`, map: null };
    },
  };
}

/** The same before-first-paint script as apps/web/app/layout.tsx (theme, accent, density). */
function bootScript(): Plugin {
  return {
    name: "hermione-boot-script",
    async transformIndexHtml() {
      const source = readFileSync(path.join(web, "lib/boot-script.ts"), "utf8");
      // The module is plain string constants; evaluate them without importing Next-only code.
      const body = source.replace(/export const bootScript = .*$/m, "").replace(/^const /gm, "var ");
      const script = new Function(`${body}; return appearanceScript + transitionGuard;`)() as string;
      return [{ tag: "script", children: script, injectTo: "head-prepend" }];
    },
  };
}

export default defineConfig({
  plugins: [swapWebModules(), serverActions(), bootScript(), react()],
  resolve: {
    alias: [
      { find: /^next\/link$/, replacement: path.join(shims, "link.tsx") },
      { find: /^next\/navigation$/, replacement: path.join(shims, "navigation.ts") },
      { find: /^next\/cache$/, replacement: path.join(shims, "cache.ts") },
      { find: /^server-only$/, replacement: path.join(shims, "empty.ts") },
      { find: /^node:crypto$/, replacement: path.join(shims, "crypto.ts") },
      { find: /^@\//, replacement: `${web}/` },
    ],
  },
  define: {
    "process.env.HERMIONE_VERSION": JSON.stringify(null),
  },
  server: { fs: { allow: [path.resolve(__dirname, "../..")] } },
  build: { outDir: "dist", sourcemap: true },
});
