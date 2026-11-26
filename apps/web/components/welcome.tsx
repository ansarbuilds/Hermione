"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveYou } from "@/app/profile-actions";
import { LogoGlyph } from "./logo";
import { Avatar } from "./avatar";
import { Icon, type IconName } from "./icons";

const roles: { label: string; icon: IconName }[] = [
  { label: "Software engineer", icon: "command" },
  { label: "Designer", icon: "palette" },
  { label: "Product manager", icon: "target" },
  { label: "Founder", icon: "sparkles" },
  { label: "Student", icon: "book" },
  { label: "Writer", icon: "edit" },
];

const focuses: { label: string; icon: IconName }[] = [
  { label: "A software project", icon: "board" },
  { label: "Personal tasks", icon: "check" },
  { label: "Planning with a team", icon: "users" },
  { label: "Notes and docs", icon: "pages" },
  { label: "Studying", icon: "book" },
  { label: "A side project", icon: "zap" },
];

const accents = [
  { id: "blue", label: "Indigo" },
  { id: "violet", label: "Violet" },
  { id: "teal", label: "Emerald" },
  { id: "orange", label: "Ember" },
  { id: "rose", label: "Rose" },
  { id: "amber", label: "Amber" },
] as const;

function applyLook(theme: string, accent: string) {
  const root = document.documentElement;
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  root.dataset.accent = accent;
  try {
    const saved = JSON.parse(localStorage.getItem("hermione-appearance-v2") ?? "{}");
    localStorage.setItem("hermione-appearance-v2", JSON.stringify({ ...saved, theme, accent }));
  } catch {}
}

export function Welcome({ initial }: { initial: { name: string; handle: string; role: string; focus: string[] } | null }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(initial?.name ?? "");
  const [handle, setHandle] = useState(initial?.handle ?? "");
  const [handleTouched, setHandleTouched] = useState(Boolean(initial));
  const [role, setRole] = useState(initial?.role ?? "");
  const [focus, setFocus] = useState<string[]>(initial?.focus ?? []);
  const [theme, setTheme] = useState("system");
  const [accent, setAccent] = useState("blue");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const first = name.trim().split(" ")[0] || "there";
  const suggested = (name.trim().split(" ")[0] ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "");

  async function finish(next: string) {
    setPending(true);
    setError(null);
    const result = await saveYou({ name, handle: handle || suggested, role, focus });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      setStep(0);
      return;
    }
    try {
      localStorage.setItem("hermione-tour", "pending");
    } catch {}
    router.push(next);
  }

  const steps = ["You", "What you do", "Your look", "Start"];

  return (
    <main className="welcome">
      <div className="welcome-brand">
        <span className="mark" aria-hidden="true">
          <LogoGlyph />
        </span>
        Hermione
      </div>
      <ol className="welcome-steps" aria-label="Steps">
        {steps.map((label, index) => (
          <li key={label} data-state={index < step ? "done" : index === step ? "current" : "next"} aria-current={index === step ? "step" : undefined}>
            <span>{index < step ? <Icon name="check" size={12} strokeWidth={3} /> : index + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      <section className="welcome-card" key={step}>
        {step === 0 ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim()) return setError("Add your name to continue.");
              setError(null);
              setStep(1);
            }}
          >
            <h1>Welcome. What should we call you?</h1>
            <p className="lede">Your name goes on the work you create and the comments you write. It stays on this machine.</p>
            <div className="welcome-you">
              <Avatar name={name.trim() || null} size={64} label="" />
              <div className="welcome-fields">
                <label className="field">
                  <span>Your name</span>
                  <input
                    autoFocus
                    value={name}
                    placeholder="Ada Lovelace"
                    maxLength={60}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (!handleTouched) setHandle("");
                    }}
                  />
                </label>
                <label className="field">
                  <span>Nickname, for @mentions</span>
                  <span className="handle-input">
                    <b>@</b>
                    <input
                      value={handle}
                      placeholder={suggested || "ada"}
                      maxLength={24}
                      onChange={(event) => {
                        setHandleTouched(true);
                        setHandle(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""));
                      }}
                    />
                  </span>
                </label>
              </div>
            </div>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <div className="welcome-actions">
              <button type="submit" className="button button-lg" disabled={!name.trim()}>
                Continue <Icon name="arrow-right" size={16} />
              </button>
            </div>
          </form>
        ) : null}

        {step === 1 ? (
          <div>
            <h1>Nice to meet you, {first}. What do you do?</h1>
            <p className="lede">This shapes the suggestions you see. Pick one, or write your own.</p>
            <div className="choice-grid" role="radiogroup" aria-label="What you do">
              {roles.map((item) => (
                <button key={item.label} type="button" role="radio" aria-checked={role === item.label} className="choice" onClick={() => setRole(item.label)}>
                  <Icon name={item.icon} size={18} />
                  {item.label}
                </button>
              ))}
            </div>
            <label className="field welcome-other">
              <span>Or in your words</span>
              <input value={roles.some((item) => item.label === role) ? "" : role} placeholder="e.g. Data scientist" maxLength={60} onChange={(event) => setRole(event.target.value)} />
            </label>
            <h2>What will you use Hermione for?</h2>
            <div className="choice-grid" role="group" aria-label="What you'll use Hermione for">
              {focuses.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={focus.includes(item.label)}
                  className="choice"
                  onClick={() => setFocus((list) => (list.includes(item.label) ? list.filter((value) => value !== item.label) : [...list, item.label]))}
                >
                  <Icon name={item.icon} size={18} />
                  {item.label}
                </button>
              ))}
            </div>
            <div className="welcome-actions">
              <button type="button" className="button button-ghost button-lg" onClick={() => setStep(0)}>Back</button>
              <button type="button" className="button button-lg" onClick={() => setStep(2)}>
                Continue <Icon name="arrow-right" size={16} />
              </button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div>
            <h1>Make it yours.</h1>
            <p className="lede">You can change these any time under Appearance.</p>
            <div className="look-themes" role="radiogroup" aria-label="Theme">
              {[
                { id: "system", label: "Match my Mac", icon: "sparkles" as IconName },
                { id: "light", label: "Light", icon: "sun" as IconName },
                { id: "dark", label: "Dark", icon: "moon" as IconName },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={theme === item.id}
                  className="theme-choice"
                  data-preview={item.id}
                  onClick={() => {
                    setTheme(item.id);
                    applyLook(item.id, accent);
                  }}
                >
                  <span className="theme-preview" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>
                    <Icon name={item.icon} size={14} /> {item.label}
                  </span>
                </button>
              ))}
            </div>
            <div className="appearance-swatches welcome-swatches" role="radiogroup" aria-label="Colour">
              {accents.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  className="swatch"
                  data-accent={item.id}
                  aria-checked={accent === item.id}
                  aria-pressed={accent === item.id}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => {
                    setAccent(item.id);
                    applyLook(theme, item.id);
                  }}
                />
              ))}
            </div>
            <div className="welcome-actions">
              <button type="button" className="button button-ghost button-lg" onClick={() => setStep(1)}>Back</button>
              <button type="button" className="button button-lg" onClick={() => setStep(3)}>
                Continue <Icon name="arrow-right" size={16} />
              </button>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div>
            <h1>You're set, {first}.</h1>
            <p className="lede">Start with the sample project to see everything working, or begin with a clean one of your own.</p>
            <div className="start-grid">
              <button type="button" className="start-card" disabled={pending} onClick={() => finish("/w/hermione")}>
                <span className="start-icon"><Icon name="sparkles" size={22} /></span>
                <strong>Explore the sample</strong>
                <span className="muted">A sprint in progress, a backlog and a handbook, with you as the owner.</span>
              </button>
              <button type="button" className="start-card" disabled={pending} onClick={() => finish("/new")}>
                <span className="start-icon alt"><Icon name="plus" size={22} /></span>
                <strong>Start my own project</strong>
                <span className="muted">An empty board and handbook with a key you choose.</span>
              </button>
            </div>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <div className="welcome-actions">
              <button type="button" className="button button-ghost button-lg" onClick={() => setStep(2)}>Back</button>
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}
