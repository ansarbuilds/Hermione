import { graceDays, planFeatures, type Feature, type PlanId } from "./plans";

/**
 * Hermione Pro licence keys, checked on the device with no network:
 *
 *   HERMIONE-<payload>.<signature>
 *
 * payload is base64url JSON (LicensePayload); signature is Ed25519 over the
 * payload text, made with the private key only the seller holds
 * (`node scripts/license.mjs issue`). Apps ship only the public key.
 *
 * The signature check itself is passed in (`Verify`): Node's crypto in
 * apps/web, Rust in the desktop app, WebCrypto in a browser tab.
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
 * Public keys whose signatures are accepted (raw Ed25519, base64url). The
 * desktop app has the same list in src-tauri/src/models.rs (a test there
 * checks they match). Add a new one before retiring the old.
 */
export const licensePublicKeys = ["7R5shO27kGv2AXgJqw2GgmEwEg4lzN5glZ5rzWAehLo"];

/** True when `signature` (base64url) is a valid Ed25519 signature of `body` by one of `keys`. */
export type Verify = (body: string, signature: string, keys: string[]) => boolean | Promise<boolean>;

export const licencePrefix = "HERMIONE-";

/** Base64url text to bytes, without Node's Buffer. */
export function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** Check a key: its form, its signature, then its dates. */
export async function checkLicenseWith(key: string, verify: Verify, now = new Date(), keys = licensePublicKeys): Promise<LicenseCheck> {
  const parts = splitLicense(key);
  if (!parts.ok) return parts;
  if (!(await verify(parts.body, parts.signature, keys))) return { ok: false, error: "This key wasn't issued for Hermione, or it was changed after it was issued." };
  return licenceState(parts.body, now);
}

/** The two halves of a key, or why it isn't one. */
export function splitLicense(key: string): { ok: true; body: string; signature: string } | { ok: false; error: string } {
  const text = key.replace(/\s+/g, "");
  if (!text.startsWith(licencePrefix)) return { ok: false, error: "That doesn't look like a Hermione licence key. It starts with HERMIONE-." };
  const [body, signature, ...rest] = text.slice(licencePrefix.length).split(".");
  if (!body || !signature || rest.length) return { ok: false, error: "The key is incomplete. Copy the whole key, including the part after the dot." };
  return { ok: true, body, signature };
}

/** What a signed payload grants on `now`. Call only after the signature checked out. */
export function licenceState(body: string, now = new Date()): LicenseCheck {
  let payload: LicensePayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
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

/** Ed25519 with WebCrypto (browsers, Node 20+, Deno): no dependencies. */
export const webVerify: Verify = async (body, signature, keys) => {
  const data = new TextEncoder().encode(body);
  let sig: Uint8Array;
  try {
    sig = fromBase64Url(signature);
  } catch {
    return false;
  }
  for (const key of keys) {
    try {
      const publicKey = await crypto.subtle.importKey("raw", fromBase64Url(key) as BufferSource, { name: "Ed25519" }, false, ["verify"]);
      if (await crypto.subtle.verify({ name: "Ed25519" }, publicKey, sig as BufferSource, data)) return true;
    } catch {
      // A browser without Ed25519, or a malformed key: not verified.
    }
  }
  return false;
};
