import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const size = 1024;
const raw = Buffer.alloc((size * 4 + 1) * size);

// macOS-style icon: a gradient squircle inset from the edge, with the
// Hermione mark (two stems joined by a curved bar) in white.
const inset = size * 0.1;
const box = size - inset * 2;
const radius = box * 0.225;
const samples = 4;

function inSquircle(x, y) {
  const lx = x - inset;
  const ly = y - inset;
  if (lx < 0 || ly < 0 || lx > box || ly > box) return false;
  const cx = Math.min(Math.max(lx, radius), box - radius);
  const cy = Math.min(Math.max(ly, radius), box - radius);
  return (lx - cx) ** 2 + (ly - cy) ** 2 <= radius ** 2;
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// The mark in unit coordinates (0..1 across the squircle).
const stroke = 0.085;
const stems = [
  [0.33, 0.27, 0.33, 0.73],
  [0.67, 0.27, 0.67, 0.73],
];
const bar = [];
for (let i = 0; i <= 24; i++) {
  const t = i / 24;
  const u = 0.33 + 0.34 * t;
  bar.push([u, 0.52 - 0.11 * Math.sin(Math.PI * t)]);
}

function inMark(u, v) {
  const half = stroke / 2;
  for (const [ax, ay, bx, by] of stems) if (segmentDistance(u, v, ax, ay, bx, by) <= half) return true;
  for (let i = 1; i < bar.length; i++) {
    if (segmentDistance(u, v, bar[i - 1][0], bar[i - 1][1], bar[i][0], bar[i][1]) <= half) return true;
  }
  return false;
}

const from = [0x43, 0x53, 0xff];
const to = [0x8b, 0x5c, 0xf6];

for (let y = 0; y < size; y++) {
  const row = y * (size * 4 + 1);
  raw[row] = 0;
  for (let x = 0; x < size; x++) {
    const i = row + 1 + x * 4;
    let cover = 0;
    let mark = 0;
    for (let sy = 0; sy < samples; sy++) {
      for (let sx = 0; sx < samples; sx++) {
        const px = x + (sx + 0.5) / samples;
        const py = y + (sy + 0.5) / samples;
        if (!inSquircle(px, py)) continue;
        cover += 1;
        if (inMark((px - inset) / box, (py - inset) / box)) mark += 1;
      }
    }
    const total = samples * samples;
    if (cover === 0) {
      raw[i + 3] = 0;
      continue;
    }
    const t = ((x - inset) + (y - inset)) / (2 * box);
    const highlight = Math.max(0, 1 - (y - inset) / (box * 0.55)) * 0.16;
    const base = from.map((c, k) => c + (to[k] - c) * Math.min(1, Math.max(0, t)));
    const lit = base.map((c) => c + (255 - c) * highlight);
    const m = mark / cover;
    raw[i] = Math.round(lit[0] * (1 - m) + 255 * m);
    raw[i + 1] = Math.round(lit[1] * (1 - m) + 255 * m);
    raw[i + 2] = Math.round(lit[2] * (1 - m) + 255 * m);
    raw[i + 3] = Math.round((cover / total) * 255);
  }
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length - 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function crc32(buffer) {
  let c = ~0;
  for (const byte of buffer) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(size, 0);
ihdr.writeUInt32BE(size, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../icon-source.png");
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(out);
