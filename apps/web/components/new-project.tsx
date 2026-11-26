"use client";

import { useState } from "react";
import { createProject } from "@/app/w/[workspace]/settings/actions";
import { Icon } from "./icons";
import { toast } from "./toaster";

function suggestKey(name: string) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, "").split(/\s+/).filter(Boolean);
  const key = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "").slice(0, 3);
  return /^[A-Z]/.test(key) ? key.slice(0, 6) : `P${key}`.slice(0, 6);
}

export function NewProjectForm() {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [touched, setTouched] = useState(false);
  const [you, setYou] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form
      className="form-grid new-project-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        setError(null);
        const result = await createProject({ name, key: key || suggestKey(name), you });
        setPending(false);
        if (result && !result.ok) {
          setError(result.error);
          toast({ message: result.error, tone: "error" });
        }
      }}
    >
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <label className="field field-wide">
        <span>Project name</span>
        <input
          required
          autoFocus
          value={name}
          placeholder="Website relaunch"
          onChange={(event) => {
            setName(event.target.value);
            if (!touched) setKey(suggestKey(event.target.value));
          }}
        />
      </label>
      <label className="field">
        <span>Key (prefix for issue keys)</span>
        <input
          required
          value={key}
          maxLength={10}
          placeholder="WEB"
          onChange={(event) => {
            setTouched(true);
            setKey(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
          }}
        />
      </label>
      <label className="field">
        <span>Your name</span>
        <input value={you} placeholder="How you appear on issues" onChange={(event) => setYou(event.target.value)} />
      </label>
      <p className="field-wide muted key-preview">
        Issues will be numbered <span className="mono">{(key || suggestKey(name) || "KEY")}-1</span>, <span className="mono">{(key || suggestKey(name) || "KEY")}-2</span>…
      </p>
      <div className="form-actions field-wide">
        <button type="submit" className="button" disabled={pending || !name.trim()}>
          {pending ? "Creating…" : "Create project"}
          <Icon name="arrow-right" size={15} />
        </button>
      </div>
    </form>
  );
}
