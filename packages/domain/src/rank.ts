// Fractional ranks: short strings that sort between any two neighbours.
//
// Moving a card only changes that card's rank, so two devices can reorder at
// the same time without renumbering each other's work. Compare ranks with
// `compareRank` (plain code-point order), never `localeCompare`.
//
// The scheme follows the well-known "fractional indexing" design: a key is an
// integer part (its first letter gives its length) plus an optional fraction.
// Appending one after another gives a0, a1 … az, b00, b01 …, so keys stay short.

const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const smallestInteger = `A${"0".repeat(26)}`;

/** The first rank of an empty list. */
export const firstRank = "a0";

export function compareRank(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function integerLength(head: string): number {
  if (head >= "a" && head <= "z") return head.charCodeAt(0) - 97 + 2;
  if (head >= "A" && head <= "Z") return 90 - head.charCodeAt(0) + 2;
  throw new Error(`Invalid rank head: ${head}`);
}

function integerPart(key: string): string {
  const part = key.slice(0, integerLength(key[0]!));
  if (part.length !== integerLength(key[0]!)) throw new Error(`Invalid rank: ${key}`);
  return part;
}

export function isRank(key: unknown): key is string {
  if (typeof key !== "string" || !key || key === smallestInteger) return false;
  try {
    const int = integerPart(key);
    const fraction = key.slice(int.length);
    return [...key].every((ch) => digits.includes(ch)) && !fraction.endsWith("0");
  } catch {
    return false;
  }
}

/** A key strictly between fractions `a` and `b` (b null = no upper bound). */
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? "0") === b[n]) n += 1;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const low = a ? digits.indexOf(a[0]!) : 0;
  const high = b !== null ? digits.indexOf(b[0]!) : digits.length;
  if (high - low > 1) return digits[Math.round((low + high) / 2)]!;
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return digits[low]! + midpoint(a.slice(1), null);
}

function increment(int: string): string | null {
  const head = int[0]!;
  const body = [...int.slice(1)];
  for (let i = body.length - 1; i >= 0; i -= 1) {
    const d = digits.indexOf(body[i]!) + 1;
    if (d < digits.length) {
      body[i] = digits[d]!;
      return head + body.join("");
    }
    body[i] = "0";
  }
  if (head === "Z") return "a0";
  if (head === "z") return null;
  const next = String.fromCharCode(head.charCodeAt(0) + 1);
  if (next > "a") body.push("0");
  else body.pop();
  return next + body.join("");
}

function decrement(int: string): string | null {
  const head = int[0]!;
  const body = [...int.slice(1)];
  for (let i = body.length - 1; i >= 0; i -= 1) {
    const d = digits.indexOf(body[i]!) - 1;
    if (d >= 0) {
      body[i] = digits[d]!;
      return head + body.join("");
    }
    body[i] = digits.at(-1)!;
  }
  if (head === "a") return `Z${digits.at(-1)}`;
  if (head === "A") return null;
  const next = String.fromCharCode(head.charCodeAt(0) - 1);
  if (next < "Z") body.push(digits.at(-1)!);
  else body.pop();
  return next + body.join("");
}

/**
 * A rank that sorts after `a` and before `b`. Either may be null for "the
 * start" or "the end". If the two are equal or out of order (two devices
 * picked the same rank), the result sorts just after `a`.
 */
export function rankBetween(a: string | null | undefined, b: string | null | undefined): string {
  const low = a ?? null;
  let high = b ?? null;
  if (low !== null && high !== null && low >= high) high = null;
  if (low === null && high === null) return firstRank;
  if (low === null) {
    const int = integerPart(high!);
    const fraction = high!.slice(int.length);
    if (int === smallestInteger) return int + midpoint("", fraction);
    if (int < high!) return int;
    const down = decrement(int);
    if (down === null) throw new Error("Ran out of ranks at the start.");
    return down;
  }
  const intA = integerPart(low);
  const fracA = low.slice(intA.length);
  if (high === null) {
    const up = increment(intA);
    return up === null ? intA + midpoint(fracA, null) : up;
  }
  const intB = integerPart(high);
  const fracB = high.slice(intB.length);
  if (intA === intB) return intA + midpoint(fracA, fracB);
  const up = increment(intA);
  if (up === null) throw new Error("Ran out of ranks.");
  if (up < high) return up;
  return intA + midpoint(fracA, null);
}

/** `count` ranks in a row, after `after` (or from the start). */
export function ranksAfter(after: string | null, count: number): string[] {
  const out: string[] = [];
  let last = after;
  for (let i = 0; i < count; i += 1) {
    last = rankBetween(last, null);
    out.push(last);
  }
  return out;
}

/** The largest rank in a list, or null when it is empty. */
export function lastRank(ranks: Iterable<string>): string | null {
  let top: string | null = null;
  for (const rank of ranks) if (top === null || rank > top) top = rank;
  return top;
}

/** The smallest rank in a list, or null when it is empty. */
export function topRank(ranks: Iterable<string>): string | null {
  let low: string | null = null;
  for (const rank of ranks) if (low === null || rank < low) low = rank;
  return low;
}

// 10, or "10" from a database column that used to hold numbers.
const legacyNumber = (rank: unknown) => {
  const n = typeof rank === "number" ? rank : typeof rank === "string" && !isRank(rank) ? Number(rank) : Number.NaN;
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
};

/**
 * Older files numbered ranks (10, 20, 15.5 …). Give every issue a string rank
 * in the same order. Issues that already have a valid string rank keep it when
 * none are numbered.
 */
export function upgradeRanks<T extends { id: string; rank: unknown }>(items: T[]): (T & { rank: string })[] {
  if (items.every((item) => isRank(item.rank))) return items as (T & { rank: string })[];
  const order = [...items].sort((x, y) => {
    const a = legacyNumber(x.rank);
    const b = legacyNumber(y.rank);
    return a - b || (x.id < y.id ? -1 : 1);
  });
  const ranks = ranksAfter(null, order.length);
  const byId = new Map(order.map((item, i) => [item.id, ranks[i]!]));
  return items.map((item) => ({ ...item, rank: byId.get(item.id)! }));
}
