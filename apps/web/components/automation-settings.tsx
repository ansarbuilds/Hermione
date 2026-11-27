"use client";

import { useState } from "react";
import type { Automation, AutomationAction, AutomationTrigger, Priority } from "@hermione/domain";
import { deleteAutomation, saveAutomation } from "@/app/w/[workspace]/settings/automation-actions";
import { priorityLabel } from "@/lib/format";
import { Icon } from "./icons";
import { Select } from "./select";
import { useAction } from "./use-action";

type Option = { value: string; label: string };

/** Automation rules (C27): "when X happens to an issue, do Y". */
export function AutomationSettings({ slug, rules, statuses, users, labels }: { slug: string; rules: Automation[]; statuses: Option[]; users: Option[]; labels: string[] }) {
  const { run } = useAction();
  const [on, setOn] = useState<"created" | "moved">("created");
  const [filter, setFilter] = useState("");
  const [statusId, setStatusId] = useState(statuses.at(-1)?.value ?? "");
  const [act, setAct] = useState<AutomationAction["do"]>("priority");
  const [value, setValue] = useState("high");

  const when = (): AutomationTrigger => (on === "moved" ? { on, statusId } : { on, label: filter.trim() || null });
  const then = (): AutomationAction => {
    switch (act) {
      case "priority":
        return { do: act, value: value as Priority };
      case "assign":
        return { do: act, userId: value };
      case "label":
        return { do: act, value };
      case "status":
        return { do: act, statusId: value };
      default:
        return { do: act };
    }
  };
  const pickAct = (next: string) => {
    setAct(next as AutomationAction["do"]);
    setValue(next === "priority" ? "high" : next === "assign" ? (users[0]?.value ?? "") : next === "status" ? (statuses[0]?.value ?? "") : "");
  };
  const needsValue = act === "priority" || act === "assign" || act === "label" || act === "status";

  return (
    <section className="settings-section" id="automations" aria-labelledby="automations-title">
      <div className="settings-intro">
        <h2 id="automations-title">Automations</h2>
        <p className="muted">Rules that do the chores: each runs right after an issue is created or moved. Changes they make show in the issue's history, and ⌘Z undoes them with the change that set them off.</p>
      </div>
      <div className="settings-body">
      {rules.length === 0 ? <p className="muted">No rules yet. Try “when an issue is created with the label bug, set priority to High”.</p> : null}
      <ul className="settings-list">
        {rules.map((rule) => (
          <li key={rule.id} data-off={!rule.enabled || undefined}>
            <Icon name="zap" size={15} />
            <span className="automation-text">{rule.name}</span>
            <span className="row-tools">
              <label className="switch-label">
                <input type="checkbox" role="switch" checked={rule.enabled} aria-label={`${rule.enabled ? "Turn off" : "Turn on"}: ${rule.name}`} onChange={() => run(() => saveAutomation(slug, { ...rule, enabled: !rule.enabled }), rule.enabled ? "Rule turned off." : "Rule turned on.")} />
                {rule.enabled ? "On" : "Off"}
              </label>
              <button type="button" className="icon-button small" aria-label={`Delete the rule: ${rule.name}`} onClick={() => run(() => deleteAutomation(slug, rule.id), "Rule removed.")}>
                <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <form
        className="automation-builder"
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await run(() => saveAutomation(slug, { when: when(), then: then() }), "Rule added.");
          if (ok) setFilter("");
        }}
      >
        <span>When</span>
        <Select className="mini-select" label="When" value={on} onChange={(next) => setOn(next as "created" | "moved")} options={[{ value: "created", label: "an issue is created" }, { value: "moved", label: "an issue moves to" }]} />
        {on === "moved" ? (
          <Select className="mini-select" label="Status" value={statusId} onChange={setStatusId} options={statuses} />
        ) : (
          <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="with label (optional)" aria-label="Only with this label" list="automation-labels" className="narrow" />
        )}
        <datalist id="automation-labels">
          {labels.map((label) => (
            <option key={label} value={label} />
          ))}
        </datalist>
        <span>then</span>
        <Select
          className="mini-select"
          label="Then"
          value={act}
          onChange={pickAct}
          options={[
            { value: "priority", label: "set priority" },
            { value: "assign", label: "assign to" },
            { value: "label", label: "add label" },
            { value: "status", label: "move to" },
            { value: "current_sprint", label: "put in the current sprint" },
            ...(on === "moved" ? [{ value: "close_children", label: "close its child issues" }] : []),
          ]}
        />
        {act === "priority" ? <Select className="mini-select" label="Priority" value={value} onChange={setValue} options={(Object.keys(priorityLabel) as Priority[]).map((key) => ({ value: key, label: priorityLabel[key] }))} /> : null}
        {act === "assign" ? <Select className="mini-select" label="Person" value={value} onChange={setValue} options={users} /> : null}
        {act === "status" ? <Select className="mini-select" label="Move to" value={value} onChange={setValue} options={statuses} /> : null}
        {act === "label" ? <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="label" aria-label="Label to add" list="automation-labels" className="narrow" /> : null}
        <button type="submit" className="button button-sm" disabled={needsValue && !value.trim()}>
          Add rule
        </button>
      </form>
      </div>
    </section>
  );
}
