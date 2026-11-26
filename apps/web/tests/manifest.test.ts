import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { readSignedManifest } from "../lib/manifest";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ format: "jwk" }).x as string;
const model = { id: "m", name: "M", detail: "", kind: "ai", file: "m.gguf", url: "https://example.com/m.gguf", size: 1, license: "Apache-2.0", minMemoryGb: 8 };
const signed = (manifest: object) => {
  const body = Buffer.from(JSON.stringify(manifest)).toString("base64url");
  return JSON.stringify({ body, signature: sign(null, Buffer.from(body), privateKey).toString("base64url") });
};

test("a signed model list is read; unsafe entries are dropped", () => {
  const text = signed({ version: 1, updated: "2026-11-26", models: [model, { ...model, id: "http", url: "http://example.com/x.gguf" }, { ...model, id: "path", file: "../../evil" }] });
  const manifest = readSignedManifest(text, [pub]);
  assert.deepEqual(manifest?.models.map((item) => item.id), ["m"]);
});

test("unsigned or altered model lists are refused", () => {
  const text = JSON.parse(signed({ version: 1, updated: "x", models: [model] }));
  const altered = Buffer.from(JSON.stringify({ version: 1, updated: "x", models: [{ ...model, url: "https://evil.example/m.gguf" }] })).toString("base64url");
  assert.equal(readSignedManifest(JSON.stringify({ ...text, body: altered }), [pub]), null);
  assert.equal(readSignedManifest("not json", [pub]), null);
  assert.equal(readSignedManifest(JSON.stringify(text), [generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x as string]), null);
});
