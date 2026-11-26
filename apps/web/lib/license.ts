import { createPublicKey, verify } from "node:crypto";
import { licencePrefix, licensePublicKeys, licenceState, splitLicense, type LicenseCheck, type LicensePayload } from "@hermione/core";

// Licence keys are read in the core (packages/core/src/licence.ts); this file
// adds Node's Ed25519 check, so the server can check a key synchronously.

export { licensePublicKeys, type LicenseCheck, type LicensePayload };

function trustedKeys(): string[] {
  const extra = process.env.HERMIONE_LICENSE_PUBLIC_KEY?.split(",").map((key) => key.trim()).filter(Boolean) ?? [];
  return [...licensePublicKeys, ...extra];
}

/** Ed25519 with Node's crypto: is `signature` (base64url) a signature of `body` by one of `keys`? */
export function nodeVerify(body: string, signature: string, keys: string[]): boolean {
  const sig = Buffer.from(signature, "base64url");
  return keys.some((x) => {
    try {
      return verify(null, Buffer.from(body), createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" }), sig);
    } catch {
      return false;
    }
  });
}

export function checkLicense(key: string, now = new Date(), keys = trustedKeys()): LicenseCheck {
  const parts = splitLicense(key);
  if (!parts.ok) return parts;
  if (!nodeVerify(parts.body, parts.signature, keys)) return { ok: false, error: "This key wasn't issued for Hermione, or it was changed after it was issued." };
  return licenceState(parts.body, now);
}

/** Make a key from a payload and a signature function (used by the issuing script and tests). */
export function encodeLicense(payload: LicensePayload, sign: (data: Buffer) => Buffer): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${licencePrefix}${body}.${sign(Buffer.from(body)).toString("base64url")}`;
}
