import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { checkLicense, encodeLicense, type LicensePayload } from "../lib/license";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ format: "jwk" }).x as string;
const signer = (data: Buffer) => sign(null, data, privateKey);
const payload = (expires: string): LicensePayload => ({ v: 1, id: "lic_1", plan: "pro", name: "Ada", email: "ada@example.com", issued: "2026-11-01T00:00:00Z", expires });

test("a signed key unlocks Pro until it expires, then has a grace period", () => {
  const key = encodeLicense(payload("2026-12-01T00:00:00Z"), signer);
  const active = checkLicense(key, new Date("2026-11-20"), [pub]);
  assert.ok(active.ok && active.state === "active" && active.features.includes("hermione_ai") && active.features.includes("hermione_web"));
  const grace = checkLicense(key, new Date("2026-12-10"), [pub]);
  assert.ok(grace.ok && grace.state === "grace" && grace.features.length > 0);
  const expired = checkLicense(key, new Date("2027-01-01"), [pub]);
  assert.ok(expired.ok && expired.state === "expired" && expired.features.length === 0);
});

test("tampered, foreign and malformed keys are refused", () => {
  const key = encodeLicense(payload("2030-01-01T00:00:00Z"), signer);
  const [body, sig] = key.slice("HERMIONE-".length).split(".");
  const forged = Buffer.from(JSON.stringify({ ...payload("2099-01-01T00:00:00Z") })).toString("base64url");
  assert.equal(checkLicense(`HERMIONE-${forged}.${sig}`, new Date(), [pub]).ok, false);
  assert.equal(checkLicense(key, new Date(), [generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x as string]).ok, false);
  assert.equal(checkLicense("not a key", new Date(), [pub]).ok, false);
  assert.equal(checkLicense(`HERMIONE-${body}`, new Date(), [pub]).ok, false);
  // Whitespace from copying out of an email is fine.
  assert.equal(checkLicense(` ${key.slice(0, 40)}\n${key.slice(40)} `, new Date("2026-11-20"), [pub]).ok, true);
});
