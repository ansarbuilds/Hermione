import { defaultCheckoutUrl, type Feature, type PlanStatus } from "@/lib/plans";

// Stands in for apps/web/app/plan-actions.ts until licences move off Node (the
// second half of B10). Everything free works; Pro features say where they are.

const notYet = { ok: false as const, error: "Licences aren't in the new app yet. Use Hermione's current desktop app for Pro." };

export async function planStatus(): Promise<PlanStatus> {
  return { plan: "free", state: "free", features: [], checkoutUrl: defaultCheckoutUrl };
}

export async function hasFeature(_feature: Feature): Promise<boolean> {
  return false;
}

export async function activateLicense(_key: string) {
  return notYet;
}

export async function removeLicense() {
  return notYet;
}
