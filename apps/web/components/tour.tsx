"use client";

import { keyCaps, keyText, useApple } from "@/lib/platform";
import { useEffect, useState } from "react";
import { Icon } from "./icons";

export const tourKey = "hermione-tour";

const tips: { icon: "command" | "sparkles" | "board"; title: string; body: string; keys?: string[] }[] = [
  { icon: "command", title: "Jump anywhere", body: "Search issues and pages, or run any command.", keys: ["⌘", "K"] },
  { icon: "sparkles", title: "Ask the assistant", body: "Type what you want, like “bugs assigned to me” or “move WEB-4 to done”.", keys: ["⌘", "J"] },
  { icon: "board", title: "Drag to plan", body: "Drag cards between columns on the board, and rows to rank the backlog. ⌘Z undoes anything." },
];

function read(): string | null {
  try {
    return localStorage.getItem(tourKey);
  } catch {
    return null;
  }
}

function write(value: string) {
  try {
    localStorage.setItem(tourKey, value);
  } catch {}
}

/** Three tips, shown once after the welcome wizard. */
export function Tour() {
  const [step, setStep] = useState<number | null>(null);
  const apple = useApple();

  useEffect(() => {
    if (read() === "pending") setStep(0);
  }, []);

  if (step === null) return null;
  const tip = tips[step];
  const close = () => {
    write("done");
    setStep(null);
  };

  return (
    <aside className="tour" role="dialog" aria-modal="false" aria-labelledby="tour-title" onKeyDown={(event) => event.key === "Escape" && close()}>
      <div className="tour-icon" aria-hidden="true">
        <Icon name={tip.icon} size={18} />
      </div>
      <div className="tour-text">
        <p className="tour-count">
          Tip {step + 1} of {tips.length}
        </p>
        <strong id="tour-title">
          {tip.title}
          {tip.keys ? (
            <span className="tour-keys">
              {keyCaps(tip.keys, apple).map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </span>
          ) : null}
        </strong>
        <p>{tip.body}</p>
        <div className="tour-actions">
          <button type="button" className="text-button" onClick={close}>
            Skip
          </button>
          <button type="button" className="button button-sm" autoFocus onClick={() => (step + 1 < tips.length ? setStep(step + 1) : close())}>
            {step + 1 < tips.length ? "Next" : "Got it"}
          </button>
        </div>
      </div>
    </aside>
  );
}
