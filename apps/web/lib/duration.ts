/** "1h 30m", "90m", "2h", "1.5h" or a bare number of minutes → minutes. */
export function parseDuration(input: string): number | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number(text) || null;
  let total = 0;
  let matched = false;
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(d|h|m)/g)) {
    matched = true;
    const n = Number(match[1]);
    total += match[2] === "d" ? n * 8 * 60 : match[2] === "h" ? n * 60 : n;
  }
  if (!matched || text.replace(/(\d+(?:\.\d+)?)\s*(d|h|m)/g, "").trim() !== "") return null;
  const minutes = Math.round(total);
  return minutes > 0 ? minutes : null;
}
