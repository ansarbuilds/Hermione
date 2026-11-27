import assert from "node:assert/strict";
import test from "node:test";
import { openConflict, type PageVersion } from "./library";

const version = (savedAt: string, conflict?: "mine" | "theirs"): PageVersion => ({ title: "T", body: savedAt, authorId: "u", savedAt, ...(conflict ? { conflict } : {}) });

test("openConflict finds the newest pair while nobody has edited since", () => {
  assert.deepEqual(openConflict([version("1"), version("2", "mine"), version("3", "theirs")]), { mine: 2, theirs: 3 });
  assert.deepEqual(openConflict([version("2", "theirs"), version("3", "mine")]), { mine: 2, theirs: 1 });
});

test("openConflict is gone once the page is edited again, and absent without a pair", () => {
  assert.equal(openConflict([version("2", "mine"), version("3", "theirs"), version("4")]), null);
  assert.equal(openConflict([version("1"), version("2")]), null);
  assert.equal(openConflict([version("3", "theirs")]), null);
  assert.equal(openConflict([]), null);
});
