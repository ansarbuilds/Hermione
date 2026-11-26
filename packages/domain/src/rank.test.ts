import assert from "node:assert/strict";
import test from "node:test";
import { compareRank, isRank, rankBetween, ranksAfter, upgradeRanks } from "./rank";

test("appending keeps ranks short and in order", () => {
  const ranks = ranksAfter(null, 5000);
  assert.equal(ranks[0], "a0");
  assert.ok(ranks.every((rank, i) => i === 0 || compareRank(ranks[i - 1]!, rank) < 0));
  assert.ok(ranks.every(isRank));
  assert.ok(ranks.at(-1)!.length <= 4);
});

test("a rank fits between any two neighbours, many times over", () => {
  let low = "a0";
  const high = "a1";
  for (let i = 0; i < 200; i += 1) {
    const mid = rankBetween(low, high);
    assert.ok(low < mid && mid < high, `${low} < ${mid} < ${high}`);
    low = mid;
  }
  let top = "a0";
  for (let i = 0; i < 200; i += 1) {
    const before = rankBetween(null, top);
    assert.ok(before < top);
    top = before;
  }
});

test("equal neighbours (two devices picked the same rank) still give a rank after the first", () => {
  assert.ok(rankBetween("a5", "a5") > "a5");
  assert.ok(rankBetween("a6", "a5") > "a6");
});

test("numbered ranks from older files keep their order", () => {
  const upgraded = upgradeRanks([
    { id: "c", rank: 30 as unknown },
    { id: "a", rank: -10 as unknown },
    { id: "b", rank: 15.5 as unknown },
  ]);
  const order = [...upgraded].sort((x, y) => compareRank(x.rank, y.rank)).map((item) => item.id);
  assert.deepEqual(order, ["a", "b", "c"]);
  assert.ok(upgraded.every((item) => isRank(item.rank)));
  const again = upgradeRanks(upgraded);
  assert.equal(again, upgraded);
});
