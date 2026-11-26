/**
 * What Hermione Pro adds. Safe to import from client components.
 *
 * The rule: everything that works on your machine today stays free. Pro pays
 * for what costs money to make and run: trained models, the web-search relay,
 * sync, signed builds.
 */

export type PlanId = "free" | "pro";

export type Feature = "hermione_ai" | "hermione_web" | "sync" | "priority_support";

export type PlanInfo = {
  id: PlanId;
  name: string;
  price: string;
  yearly?: string;
  blurb: string;
  features: { label: string; detail: string; soon?: boolean }[];
};

export const plans: Record<PlanId, PlanInfo> = {
  free: {
    id: "free",
    name: "Hermione",
    price: "Free forever",
    blurb: "The whole app, on your machine, for as many projects as you like.",
    features: [
      { label: "Every feature in the app", detail: "Board, backlog, sprints, roadmap, releases, pages, reports" },
      { label: "Built-in assistant", detail: "Everyday commands, offline, no model needed" },
      { label: "Bring your own model", detail: "Any local llama.cpp, Ollama or LM Studio server" },
      { label: "Your data, your file", detail: "Export, backups and import never need a plan" },
    ],
  },
  pro: {
    id: "pro",
    name: "Hermione Pro",
    price: "CA$10 / month",
    yearly: "CA$100 / year (2 months free)",
    blurb: "Hermione's own AI models, private web answers, and sync between your devices.",
    features: [
      { label: "Hermione AI", detail: "A model trained to run Hermione, downloaded once, runs on your Mac" },
      { label: "Hermione AI + Web", detail: "Also looks things up online; only the search words leave your Mac" },
      { label: "Sync", detail: "Mac, iPad and iPhone, end-to-end encrypted", soon: true },
      { label: "Priority support", detail: "Answers from the people who build it" },
    ],
  },
};

export const planFeatures: Record<PlanId, Feature[]> = {
  free: [],
  pro: ["hermione_ai", "hermione_web", "sync", "priority_support"],
};

/** Where "Get Pro" goes. Set HERMIONE_CHECKOUT_URL once a store is set up. */
export const defaultCheckoutUrl = "https://github.com/ansarbuilds/Hermione/blob/main/docs/pro.md";

/** Days a lapsed licence keeps working while offline, so travel never locks anyone out. */
export const graceDays = 14;

export type PlanStatus = {
  plan: PlanId;
  state: "free" | "active" | "grace" | "expired";
  features: Feature[];
  /** Who the licence belongs to. */
  name?: string;
  email?: string;
  expires?: string;
  /** Last characters of the key, for recognising it. */
  hint?: string;
  /** "owner": the maintainer's lifetime key. "developer": running from source with `pnpm dev`. */
  kind?: "subscription" | "owner" | "developer";
  checkoutUrl: string;
};
