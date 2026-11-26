"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

export type ToastInput = {
  message: string;
  tone?: "default" | "success" | "error";
  action?: { label: string; run: () => void };
  /** Milliseconds before it leaves; errors stay longer by default. */
  duration?: number;
};

type Toast = ToastInput & { id: number; leaving?: boolean };

/** Show a toast from anywhere in the client. */
export function toast(input: ToastInput | string) {
  window.dispatchEvent(new CustomEvent("hermione:toast", { detail: typeof input === "string" ? { message: input } : input }));
}

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);

  useEffect(() => {
    function onToast(event: Event) {
      const detail = (event as CustomEvent<ToastInput>).detail;
      const id = next.current++;
      setToasts((list) => [...list.slice(-3), { ...detail, id }]);
      const duration = detail.duration ?? (detail.tone === "error" ? 8000 : detail.action ? 6000 : 3200);
      window.setTimeout(() => dismiss(id), duration);
    }
    window.addEventListener("hermione:toast", onToast);
    return () => window.removeEventListener("hermione:toast", onToast);
  }, []);

  function dismiss(id: number) {
    setToasts((list) => list.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    window.setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), 220);
  }

  return (
    <div className="toaster" role="region" aria-label="Notifications">
      <div aria-live="polite" className="toaster-stack">
        {toasts.map((item) => (
          <div key={item.id} className="toast" data-tone={item.tone ?? "default"} data-leaving={item.leaving}>
            <span className="toast-icon" aria-hidden="true">
              <Icon name={item.tone === "error" ? "flag" : "check"} size={14} strokeWidth={2.4} />
            </span>
            <span className="toast-message">{item.message}</span>
            {item.action ? (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  item.action!.run();
                  dismiss(item.id);
                }}
              >
                {item.action.label}
              </button>
            ) : null}
            <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(item.id)}>
              <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
