// Builds docs/guide/*.md into a static docs site.
//   node build.mjs [outDir]      (default: ./out)
// Every page is <slug>/index.html, so all links are relative and the site works
// under any base path (it is served at ansarbuilds.dev/p/hermione/docs/).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";
import { Marked } from "marked";
import sharp from "sharp";

const HERE = import.meta.dirname;
const GUIDE = path.resolve(HERE, "../guide");
const SHOTS = path.resolve(HERE, "../screenshots/full");
const OUT = path.resolve(process.argv[2] ?? path.join(HERE, "out"));
const SITE = "https://ansarbuilds.dev/p/hermione/docs/";
const REPO = "https://github.com/ansarbuilds/Hermione";
const DESKTOP_VERSION = JSON.parse(readFileSync(path.resolve(HERE, "../../apps/desktop/package.json"), "utf8")).version;

export const NAV = [
  ["Get started", ["introduction", "install"]],
  ["Using Hermione", ["planning", "issues", "pages", "getting-around", "keyboard", "reports-and-goals", "settings", "your-data"]],
  ["The assistant", ["assistant", "ai-apps", "git", "models", "train-your-own"]],
  ["Under the hood", ["architecture", "sync", "privacy-and-security"]],
  ["More", ["pro", "faq", "changelog"]],
];
const ORDER = NAV.flatMap(([, s]) => s);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s/g, "-");

function frontMatter(src) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return [{}, src];
  const meta = Object.fromEntries(m[1].split("\n").map((l) => l.split(/:\s(.*)/s).slice(0, 2).map((v) => v.trim())));
  return [meta, src.slice(m[0].length)];
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(path.join(OUT, "assets/img"), { recursive: true });

const images = new Map(); // source path -> output name
async function image(src) {
  if (images.has(src)) return images.get(src);
  const base = path.basename(src).replace(/\.\w+$/, "");
  const name = base + (src.endsWith(".svg") ? ".svg" : ".webp");
  images.set(src, name);
  const dest = path.join(OUT, "assets/img", name);
  if (src.endsWith(".svg")) copyFileSync(src, dest);
  else await sharp(src).resize({ width: 2000, withoutEnlargement: true }).webp({ quality: 80 }).toFile(dest);
  return name;
}

const pages = [];
for (const slug of ORDER) {
  const file = path.join(GUIDE, `${slug}.md`);
  const [meta, body] = frontMatter(readFileSync(file, "utf8"));
  pages.push({ slug, meta, body });
}
const titleOf = Object.fromEntries(pages.map((p) => [p.slug, p.meta.title]));

const pending = []; // image conversions
const searchIndex = [];

for (const [i, page] of pages.entries()) {
  const toc = [];
  const marked = new Marked({ gfm: true });
  const seen = new Map();
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        let id = slugify(text);
        const n = seen.get(id) ?? 0;
        seen.set(id, n + 1);
        if (n) id += `-${n}`;
        if (depth === 1) return `<h1>${text}</h1>\n`;
        if (depth <= 3) toc.push({ id, text: text.replace(/<[^>]+>/g, ""), depth });
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-label="Link to this section">#</a>${text}</h${depth}>\n`;
      },
      code({ text, lang }) {
        if (lang === "mermaid") return `<figure class="diagram"><pre class="mermaid">${esc(text)}</pre></figure>\n`;
        return `<div class="code"><button class="copy" type="button" aria-label="Copy">Copy</button><pre><code class="lang-${esc(lang || "text")}">${esc(text)}</code></pre></div>\n`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        let h = href;
        const local = h.match(/^([a-z0-9-]+)\.md(#.*)?$/);
        if (local) {
          if (!titleOf[local[1]]) throw new Error(`${page.slug}: link to missing page ${href}`);
          h = `../${local[1]}/${local[2] ?? ""}`;
        }
        const ext = /^https?:/.test(h) && !h.startsWith(SITE);
        return `<a href="${esc(h)}"${title ? ` title="${esc(title)}"` : ""}${ext ? ' target="_blank" rel="noopener"' : ""}>${text}</a>`;
      },
      image({ href, text }) {
        const src = path.resolve(GUIDE, href);
        if (!existsSync(src)) throw new Error(`${page.slug}: missing image ${href}`);
        const alt = esc(text);
        const dark = src.replace(/-light\.(\w+)$/, "-dark.$1");
        const caption = text ? `<figcaption>${esc(text)}</figcaption>` : "";
        if (dark !== src && existsSync(dark)) {
          pending.push(image(src), image(dark));
          const l = path.basename(src).replace(/\.\w+$/, ".webp");
          const d = path.basename(dark).replace(/\.\w+$/, ".webp");
          return `<figure class="shot"><button class="zoom" type="button" aria-label="Enlarge: ${alt}"><img class="only-light" src="../assets/img/${l}" alt="${alt}" loading="lazy" width="2000" height="1250"><img class="only-dark" src="../assets/img/${d}" alt="${alt}" loading="lazy" width="2000" height="1250"></button>${caption}</figure>`;
        }
        pending.push(image(src));
        return `<figure class="chart"><img src="../assets/img/${path.basename(src)}" alt="${alt}" loading="lazy">${caption}</figure>`;
      },
      table(token) {
        const html = marked.Renderer.prototype.table.call(this, token);
        return `<div class="table">${html}</div>`;
      },
    },
  });
  const html = marked.parse(page.body);
  page.html = html;
  page.toc = toc;

  // search: one entry per section
  const plain = page.body.replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  const parts = plain.split(/\n(?=#{1,3} )/);
  const sectionSeen = new Map();
  for (const part of parts) {
    const head = part.match(/^(#{1,3}) (.*)/);
    const heading = head ? head[2].replace(/[*`]/g, "") : page.meta.title;
    let id = "";
    if (head && head[1].length > 1) {
      id = slugify(esc(head[2]).replace(/\*\*(.*?)\*\*/g, "$1").replace(/`(.*?)`/g, "$1"));
      const n = sectionSeen.get(id) ?? 0;
      sectionSeen.set(id, n + 1);
      if (n) id += `-${n}`;
    }
    const text = part.replace(/^#.*\n/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`>|#-]+/g, " ").replace(/\s+/g, " ").trim();
    searchIndex.push({ p: page.slug, t: page.meta.title, h: heading, a: id, x: text.slice(0, 600) });
  }
}
await Promise.all(pending);

const css = readFileSync(path.join(HERE, "site.css"), "utf8");
const js = readFileSync(path.join(HERE, "site.js"), "utf8");
writeFileSync(path.join(OUT, "assets/site.css"), css);
writeFileSync(path.join(OUT, "assets/site.js"), js);
writeFileSync(path.join(OUT, "assets/search.json"), JSON.stringify(searchIndex));
copyFileSync(path.join(HERE, "icon.png"), path.join(OUT, "assets/icon.png"));

const sidebar = (current) =>
  NAV.map(([group, slugs]) =>
    `<div class="nav-group"><p>${group}</p><ul>${slugs.map((s) => `<li><a href="../${s}/"${s === current ? ' aria-current="page"' : ""}>${esc(titleOf[s])}</a></li>`).join("")}</ul></div>`,
  ).join("");

for (const [i, page] of pages.entries()) {
  const prev = pages[i - 1];
  const next = pages[i + 1];
  const group = NAV.find(([, s]) => s.includes(page.slug))[0];
  const title = page.slug === "introduction" ? "Hermione docs" : `${page.meta.title} · Hermione docs`;
  const toc = page.toc.filter((t) => t.depth === 2);
  const doc = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(page.meta.description ?? "")}">
<link rel="canonical" href="${SITE}${page.slug}/">
<meta property="og:title" content="${esc(page.meta.title)} · Hermione docs">
<meta property="og:description" content="${esc(page.meta.description ?? "")}">
<meta property="og:image" content="https://ansarbuilds.dev/p/hermione/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="../assets/icon.png">
<script>try{const t=localStorage.getItem("hermione-docs-theme")||(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");document.documentElement.dataset.theme=t}catch{}</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&family=JetBrains+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../assets/site.css">
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header class="top">
  <button class="menu" type="button" aria-label="Open navigation" aria-expanded="false" aria-controls="sidebar"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  <a class="brand" href="../introduction/"><img src="../assets/icon.png" alt="" width="26" height="26">Hermione <span>Docs</span></a>
  <button class="search-open" type="button" aria-label="Search the docs"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Search</span><kbd>⌘K</kbd></button>
  <nav class="top-links" aria-label="Elsewhere">
    <a href="../../">Product</a>
    <a href="https://huggingface.co/ansarbuilds/hermione-models" target="_blank" rel="noopener">Models</a>
    <a href="${REPO}" target="_blank" rel="noopener">GitHub</a>
    <button class="theme" type="button" aria-label="Switch light or dark"><svg class="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg></button>
  </nav>
</header>
<div class="layout">
  <aside class="sidebar" id="sidebar" aria-label="Docs">${sidebar(page.slug)}
    <a class="sidebar-cta" href="../../#download">Download for Mac <span>v${esc(DESKTOP_VERSION)}</span></a>
  </aside>
  <main id="content" class="content">
    <article>
      <p class="crumb">${esc(group)}</p>
      ${page.html}
      <footer class="pager">
        ${prev ? `<a class="prev" href="../${prev.slug}/"><span>Previous</span>${esc(prev.meta.title)}</a>` : "<span></span>"}
        ${next ? `<a class="next" href="../${next.slug}/"><span>Next</span>${esc(next.meta.title)}</a>` : "<span></span>"}
      </footer>
      <p class="edit"><a href="${REPO}/blob/main/docs/guide/${page.slug}.md" target="_blank" rel="noopener">Edit this page on GitHub</a></p>
    </article>
  </main>
  <nav class="toc" aria-label="On this page">${toc.length ? `<p>On this page</p><ul>${toc.map((t) => `<li><a href="#${t.id}">${esc(t.text)}</a></li>`).join("")}</ul>` : ""}</nav>
</div>
<dialog class="search" aria-label="Search">
  <div class="search-box"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" placeholder="Search the docs" aria-label="Search the docs" autocomplete="off" spellcheck="false"><kbd>esc</kbd></div>
  <ul class="results" role="listbox"></ul>
</dialog>
<dialog class="lightbox" aria-label="Screenshot"><img alt=""></dialog>
<script type="module" src="../assets/site.js"></script>
</body>
</html>
`;
  mkdirSync(path.join(OUT, page.slug), { recursive: true });
  writeFileSync(path.join(OUT, page.slug, "index.html"), doc);
}

writeFileSync(
  path.join(OUT, "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hermione docs</title><link rel="canonical" href="${SITE}introduction/"><meta http-equiv="refresh" content="0; url=introduction/"><script>location.replace("introduction/"+location.hash)</script></head><body><p><a href="introduction/">Hermione docs</a></p></body></html>\n`,
);
console.log(`Built ${pages.length} pages, ${images.size} images, ${searchIndex.length} search entries → ${OUT}`);
