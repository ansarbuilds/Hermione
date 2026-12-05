import { attempt } from "@/lib/attempt";
import { checkLicenseWith, licensePublicKeys, webVerify } from "@hermione/core";
import { inTauri, isIosTauri, tauriVerify } from "@hermione/core/tauri";
import { readLicense, saveLicense } from "../data";
import { defaultCheckoutUrl, planFeatures, type Feature, type PlanStatus } from "@/lib/plans";

// Stands in for apps/web/app/plan-actions.ts, with the same exports. Keys are
// read in the core (packages/core/src/licence.ts); the signature is checked by
// Rust in the desktop app, or by WebCrypto in a browser tab.

const checkoutUrl = () => import.meta.env.VITE_HERMIONE_CHECKOUT_URL || defaultCheckoutUrl;

// Inside Tauri, Rust checks against the keys compiled into the app, whatever `keys` says.
const verify = (body: string, signature: string, keys: string[]) => (inTauri() ? tauriVerify(body, signature) : webVerify(body, signature, keys));
const check = (key: string) => checkLicenseWith(key, verify, new Date(), licensePublicKeys);

export async function planStatus(): Promise<PlanStatus> {
  // Everything in the iPad and iPhone app is included free, with no subscriptions or in-app purchases.
  if (isIosTauri()) {
    return {
      plan: "pro",
      state: "active",
      features: planFeatures.pro,
      kind: "owner",
      name: "iPad & iPhone (Free)",
      checkoutUrl: "",
    };
  }
  const key = await readLicense();
  const free: PlanStatus = { plan: "free", state: "free", features: [], checkoutUrl: checkoutUrl() };
  // `pnpm dev` unlocks everything, as running apps/web from source does.
  // VITE_HERMIONE_FREE=1 shows the free plan instead.
  const developer: PlanStatus = { plan: "pro", state: "active", features: planFeatures.pro, kind: "developer", name: "Developer build", checkoutUrl: checkoutUrl() };
  const fallback = import.meta.env.DEV && import.meta.env.VITE_HERMIONE_FREE !== "1" ? developer : free;
  if (!key) return fallback;
  const result = await check(key);
  if (!result.ok || result.state === "expired") return fallback.kind === "developer" ? developer : result.ok ? { ...free, state: "expired" } : free;
  return {
    plan: result.payload.plan,
    state: result.state,
    features: result.features,
    name: result.payload.name,
    email: result.payload.email,
    expires: result.payload.expires,
    hint: key.slice(-6),
    kind: result.payload.kind ?? "subscription",
    checkoutUrl: checkoutUrl(),
  };
}

export async function hasFeature(feature: Feature): Promise<boolean> {
  return (await planStatus()).features.includes(feature);
}

export async function activateLicense(key: string) {
  return attempt(async () => {
    const result = await check(key);
    if (!result.ok) throw new Error(result.error);
    if (result.state === "expired") throw new Error(`This key ended on ${new Date(result.payload.expires).toLocaleDateString()}. Your renewal email has a new one.`);
    await saveLicense(key.replace(/\s+/g, ""));
    return result.payload.name;
  });
}

export async function removeLicense() {
  return attempt(async () => {
    await saveLicense(null);
  });
}
