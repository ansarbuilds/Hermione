import { createPublicKey, verify } from "node:crypto";
import { graceDays, planFeatures, type Feature, type PlanId } from "./plans";

/**
 * Hermione Pro licence keys: checked on this machine, no network needed.
 *
 *   HERMIONE-<payload>.<signature>
 *
 * payload is base64url JSON (LicensePayload); signature is Ed25519 over the
 * payload text, made with the private key only the seller holds
 * (`node scripts/license.mjs issue`). The app ships only the public key.
 *
 * The code is open source, so anyone can build a copy without this check.
 * That's allowed. The key is what pays for the models, the web relay and sync,
 * which are served, not compiled in.
 */

export type LicensePayload = {
  v: 1;
  /** Licence id, for support and revocation lists. */
  id: string;
  plan: PlanId;
  name: string;
  email: string;
  issued: string;
  /** ISO date; subscriptions get a fresh key each renewal. */
  expires: string;
  /** Extra features on top of the plan's. */
  features?: Feature[];
  /** "owner" keys are the maintainer's own: everything, no end date to worry about. */
  kind?: "subscription" | "owner";
};

export type LicenseCheck =
  | { ok: true; payload: LicensePayload; state: "active" | "grace" | "expired"; features: Feature[] }
  | { ok: false; error: string };

/**
 * Public keys whose signatures are accepted (raw Ed25519, base64url).
 * Add a new one before retiring the old so existing keys keep working.
 */
export const licensePublicKeys = ["7R5shO27kGv2AXgJqw2GgmEwEg4lzN5glZ5rzWAehLo"];

const prefix = "HERMIONE-";

function trustedKeys(): string[] {
  const extra = process.env.HERMIONE_LICENSE_PUBLIC_KEY?.split(",").map((key) => key.trim()).filter(Boolean) ?? [];
  return [...licensePublicKeys, ...extra];
}

export function checkLicense(key: string, now = new Date(), keys = trustedKeys()): LicenseCheck {
  const text = key.replace(/\s+/g, "");
  if (!text.startsWith(prefix)) return { ok: false, error: "That doesn't look like a Hermione licence key. It starts with HERMIONE-." };
  const [body, signature, ...rest] = text.slice(prefix.length).split(".");
  if (!body || !signature || rest.length) return { ok: false, error: "The key is incomplete. Copy the whole key, including the part after the dot." };

  const data = Buffer.from(body);
  const sig = Buffer.from(signature, "base64url");
  const trusted = keys.some((x) => {
    try {
      return verify(null, data, createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" }), sig);
    } catch {
      return false;
    }
  });
  if (!trusted) return { ok: false, error: "This key wasn't issued for Hermione, or it was changed after it was issued." };

  let payload: LicensePayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "The key is signed but unreadable." };
  }
  if (payload.v !== 1 || !(payload.plan in planFeatures)) return { ok: false, error: "This key is for a newer version of Hermione. Update the app." };

  const expires = new Date(payload.expires).getTime();
  const graceEnd = expires + graceDays * 86_400_000;
  const state = now.getTime() <= expires ? "active" : now.getTime() <= graceEnd ? "grace" : "expired";
  const features = state === "expired" ? [] : [...new Set([...planFeatures[payload.plan], ...(payload.features ?? [])])];
  return { ok: true, payload, state, features };
}

/** Make a key from a payload and a signature function (used by the issuing script and tests). */
export function encodeLicense(payload: LicensePayload, sign: (data: Buffer) => Buffer): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${prefix}${body}.${sign(Buffer.from(body)).toString("base64url")}`;
}
