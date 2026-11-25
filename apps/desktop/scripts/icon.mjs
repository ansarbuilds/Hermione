import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const size = 1024;
const raw = Buffer.alloc((size * 4 + 1) * size);
const radius = size * 0.22;

function inside(x, y) {
  const left = x < radius;
  const right = x >= size - radius;
  const top = y < radius;
  const bottom = y >= size - radius;
  if (!left && !right && !top && !bottom) return true;
  if (left && top) return (x - radius) ** 2 + (y - radius) ** 2 <= radius ** 2;
  if (right && top) return (x - (size - radius)) ** 2 + (y - radius) ** 2 <= radius ** 2;
  if (left && bottom) return (x - radius) ** 2 + (y - (size - radius)) ** 2 <= radius ** 2;
  if (right && bottom) return (x - (size - radius)) ** 2 + (y - (size - radius)) ** 2 <= radius ** 2;
  return true;
}

function inH(x, y) {
  const u = x / size;
  const v = y / size;
  const stem = (u > 0.3 && u < 0.4) || (u > 0.6 && u < 0.7);
  const bar = u > 0.3 && u < 0.7 && v > 0.46 && v < 0.56;
  return v > 0.24 && v < 0.76 && (stem || bar);
}

for (let y = 0; y < size; y++) {
  const row = y * (size * 4 + 1);
  raw[row] = 0;
  for (let x = 0; x < size; x++) {
    const i = row + 1 + x * 4;
    if (!inside(x + 0.5, y + 0.5)) {
      raw[i + 3] = 0;
      continue;
    }
    if (inH(x, y)) {
      raw[i] = 246;
      raw[i + 1] = 241;
      raw[i + 2] = 231;
    } else {
      raw[i] = 33;
      raw[i + 1] = 92;
      raw[i + 2] = 69;
    }
    raw[i + 3] = 255;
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
