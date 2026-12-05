"use client";

import { useEffect, useState } from "react";
import { isIosTauri } from "@hermione/core/tauri";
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
  const [onIos, setOnIos] = useState(false);

  useEffect(() => {
    setOnIos(isIosTauri());
  }, []);

  if (onIos) {
    return (
      <section className="settings-section" id="plan" aria-labelledby="plan-title">
        <div className="settings-intro">
          <h2 id="plan-title">Plan</h2>
          <p className="muted">
            Hermione for iPad and iPhone is completely free and open source — no subscriptions, no accounts, and no in-app purchases.
          </p>
        </div>
        <div className="settings-body">
          <article className="tier-card is-current" aria-label="Included free on iPad and iPhone">
            <header>
              <h3>Everything included</h3>
              <p className="tier-price">$0</p>
            </header>
            <p className="muted">Every feature is unlocked out of the box on your iPad and iPhone.</p>
            <ul className="tier-features">
              {plans.pro.features.map((feature) => (
                <li key={feature.label}>
                  <Icon name="check" size={14} />
                  <span>
                    <strong>{feature.label}</strong>
                    <span className="muted"> {feature.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="tier-current">
              <Icon name="check" size={13} /> Free forever on iPad &amp; iPhone
            </p>
          </article>
        </div>
      </section>
    );
  }

  const pro = status.state === "active" || status.state === "grace";
  const allowExternal = true;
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
                  <a className="button button-sm" href={status.checkoutUrl} target="_blank" rel="noreferrer">
                    <Icon name="sparkles" size={14} /> Get Pro
                  </a>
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
