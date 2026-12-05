"use client";

import { useEffect, useState } from "react";
import { isIosTauri, tauriCommands, type IapStatus } from "@hermione/core/tauri";
import { activateLicense, removeLicense } from "@/app/plan-actions";
import { plans, type PlanStatus } from "@/lib/plans";
import { Icon } from "./icons";
import { useAction } from "./use-action";

const dateText = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "");

export function ProBadge({ small }: { small?: boolean }) {
  return <span className={small ? "pro-badge pro-badge-sm" : "pro-badge"}>Pro</span>;
}

export function PlanSettings({ status }: { status: PlanStatus }) {
  const { run, pending } = useAction();
  const [key, setKey] = useState("");
  const [iap, setIap] = useState<IapStatus | null>(null);
  const [iapBusy, setIapBusy] = useState(false);

  useEffect(() => {
    if (!isIosTauri()) return;
    void tauriCommands.iosIapStatus().then(setIap).catch(() => null);
  }, []);

  const pro = status.state === "active" || status.state === "grace" || Boolean(iap?.active);
  const onIos = Boolean(iap?.supported);
  const allowExternal = !onIos || Boolean(iap?.allowExternalLink);
  return (
    <section className="settings-section" id="plan" aria-labelledby="plan-title">
      <div className="settings-intro">
        <h2 id="plan-title">Plan</h2>
        <p className="muted">
          Hermione is open source and free. Pro pays for Hermione&apos;s own AI models, private web answers and sync, and for the people building them. Your work never depends on a plan: if Pro ends, everything you made stays and keeps working.
        </p>
      </div>
      <div className="settings-body">
        <div className="tier-cards">
          {(["free", "pro"] as const).map((id) => {
            const plan = plans[id];
            const current = id === "pro" ? pro : !pro;
            return (
              <article key={id} className={`tier-card${id === "pro" ? " tier-card-pro" : ""}${current ? " is-current" : ""}`} aria-label={plan.name}>
                <header>
                  <h3>
                    {plan.name} {id === "pro" ? <ProBadge small /> : null}
                  </h3>
                  <p className="tier-price">{plan.price}</p>
                  {plan.yearly ? <p className="muted tier-yearly">{plan.yearly}</p> : null}
                </header>
                <p className="muted">{plan.blurb}</p>
                <ul className="tier-features">
                  {plan.features.map((feature) => (
                    <li key={feature.label}>
                      <Icon name="check" size={14} />
                      <span>
                        <strong>{feature.label}</strong>
                        {feature.soon ? <span className="chip chip-soon">Coming</span> : null}
                        <span className="muted"> {feature.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                {current ? (
                  <p className="tier-current">
                    <Icon name="check" size={13} /> Your plan
                  </p>
                ) : id === "pro" ? (
                  <div className="form-actions" style={{ flexWrap: "wrap", gap: 8 }}>
                    {onIos ? (
                      <>
                        {(iap?.products.length ? iap.products : [
                          { id: "com.ansarbuilds.hermione.pro.monthly", displayName: "Monthly", displayPrice: "$9.99/mo", period: "monthly" },
                          { id: "com.ansarbuilds.hermione.pro.yearly", displayName: "Yearly", displayPrice: "$99/yr", period: "yearly" },
                        ]).map((product) => (
                          <button
                            key={product.id}
                            type="button"
                            className="button button-sm"
                            disabled={iapBusy}
                            onClick={async () => {
                              setIapBusy(true);
                              try {
                                const next = await tauriCommands.iosIapPurchase(product.id);
                                setIap(next);
                              } finally {
                                setIapBusy(false);
                              }
                            }}
                          >
                            <Icon name="sparkles" size={14} /> Subscribe ({product.displayPrice})
                          </button>
                        ))}
                        <button
                          type="button"
                          className="button button-sm button-ghost"
                          disabled={iapBusy}
                          onClick={async () => {
                            setIapBusy(true);
                            try {
                              const next = await tauriCommands.iosIapRestore();
                              setIap(next);
                            } finally {
                              setIapBusy(false);
                            }
                          }}
                        >
                          Restore Purchases
                        </button>
                      </>
                    ) : null}
                    {allowExternal ? (
                      <a className="button button-sm" href={status.checkoutUrl} target="_blank" rel="noreferrer">
                        <Icon name="sparkles" size={14} /> Get Pro
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        {pro ? (
          <div className="tier-licence" role="status">
            {status.kind === "developer" ? (
              <p>
                <strong>Developer build.</strong> <span className="muted">Running from source unlocks every Pro feature. Set HERMIONE_FREE=1 to see the free plan.</span>
              </p>
            ) : (
              <p>
                Licensed to <strong>{status.name}</strong>
                {status.email ? ` (${status.email})` : ""}.{" "}
                {status.kind === "owner" ? (
                  <span className="muted">Owner licence: every feature, no renewals.</span>
                ) : status.state === "grace" ? (
                  <span className="tier-warn">It ended on {dateText(status.expires)}; Pro keeps working for a few more days. Paste your renewal key below.</span>
                ) : (
                  <span className="muted">Renews or ends {dateText(status.expires)}.</span>
                )}
              </p>
            )}
            {status.kind === "developer" ? null : (
              <button
                type="button"
                className="button button-sm button-ghost"
                disabled={pending}
                onClick={() => {
                  if (window.confirm("Remove the licence from this Mac? Your work stays; Pro features switch off until you add a key again.")) void run(() => removeLicense(), "Licence removed.");
                }}
              >
                Remove licence
              </button>
            )}
          </div>
        ) : status.state === "expired" ? (
          <p className="tier-warn">Your Pro licence has ended. Everything you made is still here.</p>
        ) : null}

        {iap?.error ? <p className="tier-warn">{iap.error}</p> : null}

        {allowExternal ? (
          <form
            className="settings-form tier-key-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const result = await run(() => activateLicense(key), "Hermione Pro is on. Thank you!");
              if (result !== undefined) setKey("");
            }}
          >
            <label className="field field-wide">
              <span>{pro ? "Renewal or new key" : "Have a licence key?"}</span>
              <textarea rows={2} value={key} spellCheck={false} placeholder="HERMIONE-…" onChange={(event) => setKey(event.target.value)} />
            </label>
            <div className="form-actions field-wide">
              <button type="submit" className="button button-sm" disabled={pending || !key.trim()}>
                Activate
              </button>
              <span className="muted">Checked on this device. Nothing is sent anywhere.</span>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}
