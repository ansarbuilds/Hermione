import assert from "node:assert/strict";
import test from "node:test";
import { changelog, compareVersions, releasesBetween } from "../lib/changelog";

test("versions compare numerically", () => {
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
  assert.equal(compareVersions("1.0", "1.0.0"), 0);
  assert.ok(compareVersions("0.2.0", "0.3.0") < 0);
});

test("only releases after the one you saw, up to the one you run", () => {
  assert.deepEqual(releasesBetween("0.2.0", "0.3.0").map((r) => r.version), ["0.3.0"]);
  assert.deepEqual(releasesBetween("0.1.0", "0.3.0").map((r) => r.version), ["0.3.0", "0.2.0"]);
  assert.deepEqual(releasesBetween("0.3.0", "0.3.0"), []);
});

test("changelog is newest first", () => {
  for (let i = 1; i < changelog.length; i += 1) assert.ok(compareVersions(changelog[i - 1].version, changelog[i].version) > 0);
});
