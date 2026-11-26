import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import test from "node:test";
import { checkLicenseWith, webVerify, type LicensePayload, type Verify } from "./index";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ format: "jwk" }).x as string;
const nodeVerify: Verify = (body, signature, keys) =>
  keys.some((x) => verify(null, Buffer.from(body), createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" }), Buffer.from(signature, "base64url")));
const key = (payload: LicensePayload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `HERMIONE-${body}.${sign(null, Buffer.from(body), privateKey).toString("base64url")}`;
};
const payload: LicensePayload = { v: 1, id: "l1", plan: "pro", name: "Ada", email: "ada@example.com", issued: "2026-01-01", expires: "2026-12-31" };

test("a signed key grants its plan, then a grace period, then nothing", async () => {
  const active = await checkLicenseWith(key(payload), nodeVerify, new Date("2026-06-01"), [pub]);
  assert.ok(active.ok && active.state === "active" && active.features.includes("hermione_ai"));
  const grace = await checkLicenseWith(key(payload), nodeVerify, new Date("2027-01-05"), [pub]);
  assert.ok(grace.ok && grace.state === "grace");
  const expired = await checkLicenseWith(key(payload), nodeVerify, new Date("2027-03-01"), [pub]);
  assert.ok(expired.ok && expired.state === "expired" && expired.features.length === 0);
});

test("altered, foreign and malformed keys are refused, with a reason", async () => {
  const [head, signature] = key(payload).split(".");
  const altered = `HERMIONE-${Buffer.from(JSON.stringify({ ...payload, expires: "2099-01-01" })).toString("base64url")}.${signature}`;
  assert.equal((await checkLicenseWith(altered, nodeVerify, new Date(), [pub])).ok, false);
  const other = generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x as string;
  assert.equal((await checkLicenseWith(key(payload), nodeVerify, new Date(), [other])).ok, false);
  const wrong = await checkLicenseWith("nope", nodeVerify);
  assert.ok(!wrong.ok && /starts with HERMIONE-/.test(wrong.error));
  const half = await checkLicenseWith(head!, nodeVerify);
  assert.ok(!half.ok && /incomplete/.test(half.error));
});

test("WebCrypto checks the same signatures as Node", async () => {
  const good = await checkLicenseWith(key(payload), webVerify, new Date("2026-06-01"), [pub]);
  assert.ok(good.ok && good.state === "active");
  const other = generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x as string;
  assert.equal((await checkLicenseWith(key(payload), webVerify, new Date(), [other])).ok, false);
});
