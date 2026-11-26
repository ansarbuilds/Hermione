#!/usr/bin/env node
// Make and check Hermione Pro licence keys. Node's built-in crypto only.
//
//   node scripts/license.mjs keygen                 # once: makes the signing key
//   node scripts/license.mjs issue --name "Ada Lovelace" --email ada@example.com --months 1
//   node scripts/license.mjs issue --name "Ada" --email ada@example.com --years 1
//   node scripts/license.mjs issue --owner --name "Your Name"   # your own lifetime key
//   node scripts/license.mjs verify HERMIONE-...
//   node scripts/license.mjs sign-manifest models.src.json models.json   # the model list the app downloads
//
// The private key lives in ~/.hermione-license/private.pem (or HERMIONE_LICENSE_KEY_FILE).
// Never commit it. Back it up somewhere safe: if it's lost, new keys need a new
// public key in apps/web/lib/license.ts and an app update.
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const keyFile = process.env.HERMIONE_LICENSE_KEY_FILE ?? path.join(homedir(), ".hermione-license", "private.pem");
const [command, ...rest] = process.argv.slice(2);

function flag(name, fallback) {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
}

function publicRaw(privateKey) {
  return createPublicKey(privateKey).export({ format: "jwk" }).x;
}

function loadKey() {
  if (!existsSync(keyFile)) {
    console.error(`No signing key at ${keyFile}. Run: node scripts/license.mjs keygen`);
    process.exit(1);
  }
  return createPrivateKey(readFileSync(keyFile));
}

if (command === "keygen") {
  if (existsSync(keyFile) && !rest.includes("--force")) {
    console.error(`${keyFile} already exists. Keys issued with it would stop working if you replaced it. Pass --force to do it anyway.`);
    process.exit(1);
  }
  const { privateKey } = generateKeyPairSync("ed25519");
  mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  writeFileSync(keyFile, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  console.log(`Private key: ${keyFile}  (back it up; never commit it)`);
  console.log(`Public key:  ${publicRaw(privateKey)}`);
  console.log("Put the public key in licensePublicKeys in apps/web/lib/license.ts.");
} else if (command === "issue") {
  const owner = rest.includes("--owner");
  const name = flag("name");
  const email = flag("email", owner ? "" : undefined);
  if (!name || email === undefined) {
    console.error('Usage: issue --name "Full Name" --email person@example.com [--months 1 | --years 1 | --days 30] [--plan pro]');
    process.exit(1);
  }
  const expires = new Date();
  const years = Number(flag("years", owner ? 75 : 0));
  const months = Number(flag("months", years ? 0 : 1));
  const days = Number(flag("days", 0));
  expires.setUTCFullYear(expires.getUTCFullYear() + years);
  expires.setUTCMonth(expires.getUTCMonth() + months);
  // A few extra days so a renewal that arrives late never interrupts anyone.
  expires.setUTCDate(expires.getUTCDate() + days + 3);
  const payload = { v: 1, id: randomUUID(), plan: flag("plan", "pro"), name, email, issued: new Date().toISOString(), expires: expires.toISOString(), ...(owner ? { kind: "owner" } : {}) };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign(null, Buffer.from(body), loadKey()).toString("base64url");
  console.log(`HERMIONE-${body}.${signature}`);
} else if (command === "verify") {
  const key = (rest[0] ?? "").trim();
  const [body, signature] = key.replace(/^HERMIONE-/, "").split(".");
  const pub = createPublicKey(loadKey());
  const ok = body && signature && verify(null, Buffer.from(body), pub, Buffer.from(signature, "base64url"));
  if (!ok) {
    console.error("Not valid for this signing key.");
    process.exit(1);
  }
  console.log(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
} else if (command === "sign-manifest") {
  // Input: { "version": 1, "models": [ { id, name, detail, kind, file, url, size, sha256, license, minMemoryGb, recommended } ] }
  const [input, output = "models.json"] = rest;
  if (!input) {
    console.error("Usage: sign-manifest models.src.json [models.json]");
    process.exit(1);
  }
  const manifest = { ...JSON.parse(readFileSync(input, "utf8")), version: 1, updated: new Date().toISOString() };
  for (const model of manifest.models ?? []) {
    for (const field of ["id", "name", "kind", "file", "url", "size", "license", "minMemoryGb"]) {
      if (model[field] === undefined) throw new Error(`Model ${model.id ?? "?"} is missing "${field}".`);
    }
    if (!model.sha256) console.warn(`Warning: ${model.id} has no sha256; downloads won't be verified.`);
  }
  const body = Buffer.from(JSON.stringify(manifest)).toString("base64url");
  writeFileSync(output, JSON.stringify({ body, signature: sign(null, Buffer.from(body), loadKey()).toString("base64url") }) + "\n");
  console.log(`Signed ${manifest.models.length} model(s) into ${output}. Attach it to the latest GitHub release as models.json.`);
} else if (command === "public") {
  console.log(publicRaw(loadKey()));
} else {
  console.log("Commands: keygen, issue, verify, sign-manifest, public. See the top of this file.");
}
