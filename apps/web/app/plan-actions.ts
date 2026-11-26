"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import { checkLicense } from "@/lib/license";
import { readLicense, saveLicense } from "@/lib/local-store";
import { defaultCheckoutUrl, planFeatures, type Feature, type PlanStatus } from "@/lib/plans";

const checkoutUrl = () => process.env.HERMIONE_CHECKOUT_URL || defaultCheckoutUrl;

export async function planStatus(): Promise<PlanStatus> {
  const key = await readLicense();
  const free: PlanStatus = { plan: "free", state: "free", features: [], checkoutUrl: checkoutUrl() };
  // Running from source unlocks everything, so Pro features can be built and
  // tested without a key. HERMIONE_FREE=1 shows the free plan instead.
  const developer: PlanStatus = { plan: "pro", state: "active", features: planFeatures.pro, kind: "developer", name: "Developer build", checkoutUrl: checkoutUrl() };
  const fallback = process.env.NODE_ENV === "development" && process.env.HERMIONE_FREE !== "1" ? developer : free;
  if (!key) return fallback;
  const check = checkLicense(key);
  if (!check.ok || check.state === "expired") return fallback.kind === "developer" ? developer : check.ok ? { ...free, state: "expired" } : free;
  return {
    plan: check.payload.plan,
    state: check.state,
    features: check.features,
    name: check.payload.name,
    email: check.payload.email,
    expires: check.payload.expires,
    hint: key.slice(-6),
    kind: check.payload.kind ?? "subscription",
    checkoutUrl: checkoutUrl(),
  };
}

export async function hasFeature(feature: Feature): Promise<boolean> {
  return (await planStatus()).features.includes(feature);
}

export async function activateLicense(key: string) {
  return attempt(async () => {
    const check = checkLicense(key);
    if (!check.ok) throw new Error(check.error);
    if (check.state === "expired") throw new Error(`This key ended on ${new Date(check.payload.expires).toLocaleDateString()}. Your renewal email has a new one.`);
    await saveLicense(key.replace(/\s+/g, ""));
    revalidatePath("/", "layout");
    return check.payload.name;
  });
}

export async function removeLicense() {
  return attempt(async () => {
    await saveLicense(null);
    revalidatePath("/", "layout");
  });
}
