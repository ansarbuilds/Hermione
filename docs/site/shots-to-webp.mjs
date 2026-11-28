// Converts the JPEGs written by apps/app/e2e/docs-shots.spec.ts to WebP in place.
//   DOCS_SHOTS=1 pnpm --filter @hermione/app exec playwright test docs-shots && node docs/site/shots-to-webp.mjs
import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const dir = path.resolve(import.meta.dirname, "../screenshots/full");
const jpgs = readdirSync(dir).filter((f) => f.endsWith(".jpg"));
for (const f of jpgs) {
  await sharp(path.join(dir, f)).resize({ width: 2000, withoutEnlargement: true }).webp({ quality: 80 }).toFile(path.join(dir, f.replace(/\.jpg$/, ".webp")));
  rmSync(path.join(dir, f));
}
console.log(`Converted ${jpgs.length} screenshots in ${dir}`);
