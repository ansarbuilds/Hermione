"use client";
// avoid-ai-design-ignore: I2 (emoji here are project icons people pick)

import { useRef, useState } from "react";
import type { CustomField, CustomFieldType, Recurring, RequirableField, StatusCategory } from "@hermione/domain";
import { localDay, projectColors } from "@hermione/core";
import { formatTimestamp } from "@/lib/format";
import { purgeTrash, restoreFromTrash } from "@/app/w/[workspace]/settings/trash-actions";
import { deleteRecurring, saveRecurring } from "@/app/w/[workspace]/settings/recurring-actions";
import {
  deleteCustomField,
  deleteLabel,
  deleteStatus,
  importIssues,
  moveStatus,
  removePerson,
  removeWorkspace,
  resetSampleWorkspace,
  saveCustomField,
  saveLabel,
  savePerson,
  saveStatus,
  updateProject,
  saveStatusRules,
  setProjectArchived,
  setProjectLook,
} from "@/app/w/[workspace]/settings/actions";
import { ExportLink } from "./file-links";
import { importEverything, moveDataFolder, restoreBackup, useDefaultDataFolder } from "@/app/desktop-actions";
import { saveYou } from "@/app/profile-actions";
import { Avatar } from "./avatar";
import { Icon } from "./icons";
import { Select } from "./select";
import { useAction } from "./use-action";

const categories: { value: StatusCategory; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];

const swatches = ["#2563eb", "#0b6aa2", "#0f766e", "#2f7d4f", "#5f7a1f", "#a15c07", "#c2410c", "#c2362b", "#8a3b55", "#9a4d16", "#5b5f6b", "#111318"];

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="settings-section" id={id} aria-labelledby={`${id}-title`}>
      <div className="settings-intro">
        <h2 id={`${id}-title`}>{title}</h2>
        <p className="muted">{description}</p>
      </div>
      <div className="settings-body">{children}</div>
    </section>
  );
}

export function YouSettings({ profile }: { profile: { name: string; handle: string; role: string; focus: string[] } | null }) {
  const { run } = useAction();
  const [value, setValue] = useState({ name: profile?.name ?? "", handle: profile?.handle ?? "", role: profile?.role ?? "" });
  return (
    <Section id="you" title="You" description="Your name and nickname appear on everything you create, in every project. They never leave this machine.">
      <form className="settings-form" onSubmit={(event) => { event.preventDefault(); void run(() => saveYou({ ...value, focus: profile?.focus ?? [] }), "Profile saved."); }}>
        <label className="field">
          <span>Your name</span>
          <input value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
        </label>
        <label className="field">
          <span>Nickname (@)</span>
          <input value={value.handle} onChange={(event) => setValue({ ...value, handle: event.target.value.toLowerCase() })} />
        </label>
        <label className="field field-wide">
          <span>What you do</span>
          <input value={value.role} placeholder="e.g. Product designer" onChange={(event) => setValue({ ...value, role: event.target.value })} />
        </label>
        <div className="form-actions field-wide">
          <button type="submit" className="button button-sm">Save</button>
        </div>
      </form>
    </Section>
  );
}

const projectEmoji = ["🚀", "📦", "🛠️", "🎯", "📱", "🌐", "🧪", "📚", "🎨", "💡", "🔒", "⚡"];
const colorNames: Record<string, string> = { indigo: "Indigo", violet: "Violet", teal: "Teal", green: "Green", orange: "Orange", rose: "Rose", amber: "Amber", slate: "Graphite" };

export function ProjectSettings({ slug, name, description, projectKey, icon = null, color = null, archived = false }: { slug: string; name: string; description: string; projectKey: string; icon?: string | null; color?: string | null; archived?: boolean }) {
  const { run } = useAction();
  const [value, setValue] = useState({ name, description });
  return (
    <Section id="project" title="Project" description="The name shows in the sidebar and the window title. The key prefixes every issue and can't change once issues exist.">
      <form className="settings-form" onSubmit={(event) => { event.preventDefault(); void run(() => updateProject(slug, value), "Project saved."); }}>
        <label className="field">
          <span>Name</span>
          <input value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
        </label>
        <label className="field">
          <span>Key</span>
          <input value={projectKey} disabled />
        </label>
        <label className="field field-wide">
          <span>Description</span>
          <input value={value.description} placeholder="What the project is for" onChange={(event) => setValue({ ...value, description: event.target.value })} />
        </label>
        <div className="form-actions field-wide">
          <button type="submit" className="button button-sm">Save</button>
        </div>
      </form>
      <div className="project-look">
        <div>
          <p className="field-label" id="project-icon-label">Icon</p>
          <div className="swatches" role="radiogroup" aria-labelledby="project-icon-label">
            <button type="button" role="radio" aria-checked={!icon} className="swatch-emoji" aria-label={`The key, ${projectKey.slice(0, 2)}`} onClick={() => run(() => setProjectLook(slug, { icon: null }), "Icon cleared.")}>
              <span className="mono">{projectKey.slice(0, 2)}</span>
            </button>
            {projectEmoji.map((emoji) => (
              <button key={emoji} type="button" role="radio" aria-checked={icon === emoji} className="swatch-emoji" aria-label={emoji} onClick={() => run(() => setProjectLook(slug, { icon: emoji }), "Icon set.")}>
                {emoji}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="field-label" id="project-color-label">Colour</p>
          <div className="swatches" role="radiogroup" aria-labelledby="project-color-label">
            <button type="button" role="radio" aria-checked={!color} className="swatch-color" data-color="" aria-label="The accent colour" onClick={() => run(() => setProjectLook(slug, { color: null }), "Colour cleared.")} />
            {projectColors.map((name) => (
              <button key={name} type="button" role="radio" aria-checked={color === name} className="swatch-color" data-color={name} aria-label={colorNames[name] ?? name} onClick={() => run(() => setProjectLook(slug, { color: name }), `${colorNames[name] ?? name} it is.`)} />
            ))}
          </div>
        </div>
        <div>
          <p className="field-label">{archived ? "This project is archived" : "Archive"}</p>
          <p className="muted">{archived ? "It's out of the switcher's main list. Everything in it is kept." : "Done with it for now? Archiving moves it out of the switcher's main list. Nothing is deleted."}</p>
          <button type="button" className="button button-sm button-ghost" onClick={() => run(() => setProjectArchived(slug, !archived), archived ? "Project restored." : "Project archived.")}>
            <Icon name={archived ? "history" : "folder"} size={14} /> {archived ? "Restore project" : "Archive project"}
          </button>
        </div>
      </div>
    </Section>
  );
}

const requirableOptions: { value: RequirableField; label: string }[] = [
  { value: "assigneeId", label: "Assignee" },
  { value: "storyPoints", label: "Story points" },
  { value: "estimateMinutes", label: "Estimate" },
  { value: "dueOn", label: "Due date" },
  { value: "description", label: "Description" },
];

/** Which statuses can move into this one, and what an issue needs first (C26). */
function StatusRules({ slug, status, statuses }: { slug: string; status: { id: string; name: string; from?: string[]; requires?: RequirableField[] }; statuses: { id: string; name: string }[] }) {
  const { run } = useAction();
  // Shown at once; the saved rules come back with the next render.
  const [from, setFrom] = useState(status.from ?? []);
  const [requires, setRequires] = useState<RequirableField[]>(status.requires ?? []);
  const save = async (next: { from?: string[]; requires?: RequirableField[] }) => {
    const before = { from, requires };
    if (next.from) setFrom(next.from);
    if (next.requires) setRequires(next.requires);
    const ok = await run(() => saveStatusRules(slug, status.id, next.from ?? from, next.requires ?? requires), "Rules saved.");
    if (!ok) {
      setFrom(before.from);
      setRequires(before.requires);
    }
  };
  return (
    <div className="status-rules">
      <fieldset>
        <legend>Can come from</legend>
        <label className="check">
          <input type="checkbox" checked={!from.length} onChange={() => save({ from: [] })} /> Any status
        </label>
        {statuses
          .filter((other) => other.id !== status.id)
          .map((other) => (
            <label key={other.id} className="check">
              <input type="checkbox" checked={from.includes(other.id)} onChange={(event) => save({ from: event.target.checked ? [...from, other.id] : from.filter((id) => id !== other.id) })} /> {other.name}
            </label>
          ))}
      </fieldset>
      <fieldset>
        <legend>Needs before moving in</legend>
        {requirableOptions.map((option) => (
          <label key={option.value} className="check">
            <input type="checkbox" checked={requires.includes(option.value)} onChange={(event) => save({ requires: event.target.checked ? [...requires, option.value] : requires.filter((field) => field !== option.value) })} /> {option.label}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

export function WorkflowSettings({ slug, statuses }: { slug: string; statuses: { id: string; name: string; key: string; category: StatusCategory; count: number; from?: string[]; requires?: RequirableField[] }[] }) {
  const { run } = useAction();
  const [rules, setRules] = useState<string | null>(null);
  const [adding, setAdding] = useState({ name: "", category: "in_progress" as StatusCategory });
  const [removing, setRemoving] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  return (
    <Section id="workflow" title="Workflow" description="Statuses become board columns, in this order. The category decides what counts as started and done for progress and reports.">
      <ol className="settings-list">
        {statuses.map((status, index) => (
          <li key={status.id}>
            <span className="dot" data-status={status.key} aria-hidden="true" />
            <input className="inline-field small wide" defaultValue={status.name} aria-label={`Name of ${status.name}`} onBlur={(event) => event.target.value.trim() !== status.name && run(() => saveStatus(slug, { id: status.id, name: event.target.value, category: status.category }), "Status renamed.")} />
            <Select className="mini-select" label={`Category of ${status.name}`} value={status.category} onChange={(value) => run(() => saveStatus(slug, { id: status.id, name: status.name, category: value as StatusCategory }), "Category saved.")} options={categories} />
            <span className="muted">{status.count} issues</span>
            {status.from?.length || status.requires?.length ? <span className="rule-chip" title="This status has rules">Rules</span> : null}
            <span className="row-tools">
              <button type="button" className="text-button" aria-expanded={rules === status.id} aria-label={`Rules for ${status.name}`} onClick={() => setRules(rules === status.id ? null : status.id)}>
                Rules
              </button>
              <button type="button" className="icon-button small" aria-label={`Move ${status.name} left`} disabled={index === 0} onClick={() => run(() => moveStatus(slug, status.id, -1))}>
                <Icon name="chevron-down" size={14} style={{ transform: "rotate(180deg)" }} />
              </button>
              <button type="button" className="icon-button small" aria-label={`Move ${status.name} right`} disabled={index === statuses.length - 1} onClick={() => run(() => moveStatus(slug, status.id, 1))}>
                <Icon name="chevron-down" size={14} />
              </button>
              <button type="button" className="icon-button small" aria-label={`Remove ${status.name}`} onClick={() => { setRemoving(status.id); setTarget(statuses.find((item) => item.id !== status.id)?.id ?? ""); }}>
                <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
              </button>
            </span>
            {removing === status.id ? (
              <span className="confirm wide-confirm">
                Move its {status.count} issues to
                <Select className="mini-select" label="Move issues to" value={target} onChange={setTarget} options={statuses.filter((item) => item.id !== status.id).map((item) => ({ value: item.id, label: item.name }))} />
                <button type="button" className="button button-sm button-danger" onClick={async () => { const ok = await run(() => deleteStatus(slug, status.id, target), "Status removed."); if (ok) setRemoving(null); }}>Remove</button>
                <button type="button" className="button button-sm button-ghost" onClick={() => setRemoving(null)}>Keep</button>
              </span>
            ) : null}
            {rules === status.id ? <StatusRules slug={slug} status={status} statuses={statuses} /> : null}
          </li>
        ))}
      </ol>
      <form className="inline-add" onSubmit={async (event) => { event.preventDefault(); const ok = await run(() => saveStatus(slug, adding), "Status added."); if (ok) setAdding({ ...adding, name: "" }); }}>
        <input value={adding.name} placeholder="New status, e.g. Blocked" aria-label="New status name" onChange={(event) => setAdding({ ...adding, name: event.target.value })} />
        <Select className="mini-select" label="Category" value={adding.category} onChange={(value) => setAdding({ ...adding, category: value as StatusCategory })} options={categories} />
        <button type="submit" className="button button-sm" disabled={!adding.name.trim()}>Add status</button>
      </form>
    </Section>
  );
}

export function PeopleSettings({ slug, people, meId }: { slug: string; people: { id: string; name: string; handle: string; email: string; role: string; assigned: number }[]; meId: string | null }) {
  const { run } = useAction();
  const [draft, setDraft] = useState({ name: "", handle: "", email: "" });
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <Section id="people" title="People" description="Everyone who can be assigned work or mentioned. Hermione runs on this machine, so these are names, not accounts.">
      <ul className="settings-list">
        {people.map((person) => (
          <li key={person.id}>
            <Avatar name={person.name} size={28} label="" />
            {person.id === meId ? (
              <strong className="you-name">{person.name} <span className="muted">@{person.handle}, change it under You</span></strong>
            ) : (
            <>
            <input className="inline-field small wide" defaultValue={person.name} aria-label={`Name of ${person.name}`} onBlur={(event) => event.target.value.trim() !== person.name && run(() => savePerson(slug, { id: person.id, name: event.target.value, handle: person.handle, email: person.email }), "Saved.")} />
            <input className="inline-field small" defaultValue={person.handle} aria-label={`Handle of ${person.name}`} onBlur={(event) => event.target.value.trim() !== person.handle && run(() => savePerson(slug, { id: person.id, name: person.name, handle: event.target.value, email: person.email }), "Handle saved.")} />
            </>
            )}
            <span className="muted">{person.id === meId ? "You, " : ""}{person.role}, {person.assigned} assigned</span>
            {person.id !== meId ? (
              confirm === person.id ? (
                <span className="confirm">
                  Remove? Their issues become unassigned.
                  <button type="button" className="button button-sm button-danger" onClick={() => run(() => removePerson(slug, person.id), "Removed.")}>Remove</button>
                  <button type="button" className="button button-sm button-ghost" onClick={() => setConfirm(null)}>Keep</button>
                </span>
              ) : (
                <button type="button" className="icon-button small" aria-label={`Remove ${person.name}`} onClick={() => setConfirm(person.id)}>
                  <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
                </button>
              )
            ) : null}
          </li>
        ))}
      </ul>
      <form className="inline-add" onSubmit={async (event) => { event.preventDefault(); const ok = await run(() => savePerson(slug, draft), `${draft.name} added.`); if (ok) setDraft({ name: "", handle: "", email: "" }); }}>
        <input value={draft.name} placeholder="Name" aria-label="New person's name" onChange={(event) => setDraft({ ...draft, name: event.target.value, handle: draft.handle || "" })} />
        <input className="narrow" value={draft.handle} placeholder="handle" aria-label="Handle for mentions" onChange={(event) => setDraft({ ...draft, handle: event.target.value })} />
        <input value={draft.email} placeholder="Email (optional)" aria-label="Email" onChange={(event) => setDraft({ ...draft, email: event.target.value })} />
        <button type="submit" className="button button-sm" disabled={!draft.name.trim() || draft.handle.trim().length < 2}>Add person</button>
      </form>
    </Section>
  );
}

export function LabelSettings({ slug, labels }: { slug: string; labels: { name: string; color: string; count: number }[] }) {
  const { run } = useAction();
  const [picking, setPicking] = useState<string | null>(null);
  return (
    <Section id="labels" title="Labels" description="Colours show on cards and in lists. Renaming a label changes it on every issue.">
      {labels.length === 0 ? <p className="muted">No labels yet. Add them on issues; they appear here.</p> : null}
      <ul className="settings-list">
        {labels.map((label) => (
          <li key={label.name}>
            <span className="label-pill" style={{ "--label": label.color } as React.CSSProperties}>{label.name}</span>
            <input className="inline-field small" defaultValue={label.name} aria-label={`Rename ${label.name}`} onBlur={(event) => event.target.value.trim() && event.target.value.trim() !== label.name && run(() => saveLabel(slug, { name: label.name, rename: event.target.value, color: label.color }), "Label renamed.")} />
            <span className="muted">{label.count} issues</span>
            <span className="row-tools">
              <button type="button" className="swatch-button" style={{ background: label.color }} aria-label={`Colour of ${label.name}`} onClick={() => setPicking(picking === label.name ? null : label.name)} />
              <button type="button" className="icon-button small" aria-label={`Delete ${label.name}`} onClick={() => run(() => deleteLabel(slug, label.name), `${label.name} removed from every issue.`)}>
                <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
              </button>
            </span>
            {picking === label.name ? (
              <span className="swatch-row">
                {swatches.map((color) => (
                  <button key={color} type="button" style={{ background: color }} aria-label={color} aria-pressed={color === label.color} onClick={() => { setPicking(null); void run(() => saveLabel(slug, { name: label.name, color })); }} />
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function FieldSettings({ slug, fields }: { slug: string; fields: CustomField[] }) {
  const { run } = useAction();
  const [draft, setDraft] = useState({ name: "", type: "text" as CustomFieldType, options: "" });
  return (
    <Section id="fields" title="Custom fields" description="Extra details on every issue, edited from its Details panel.">
      <ul className="settings-list">
        {fields.map((field) => (
          <li key={field.id}>
            <Icon name="hash" size={15} />
            <strong>{field.name}</strong>
            <span className="muted">{field.type}{field.options?.length ? `: ${field.options.join(", ")}` : ""}</span>
            <span className="row-tools">
              <button type="button" className="icon-button small" aria-label={`Delete ${field.name}`} onClick={() => run(() => deleteCustomField(slug, field.id), "Field removed.")}>
                <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <form className="inline-add" onSubmit={async (event) => { event.preventDefault(); const ok = await run(() => saveCustomField(slug, draft), "Field added."); if (ok) setDraft({ name: "", type: "text", options: "" }); }}>
        <input value={draft.name} placeholder="Field name, e.g. Customer" aria-label="Field name" onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        <Select className="mini-select" label="Field type" value={draft.type} onChange={(value) => setDraft({ ...draft, type: value as CustomFieldType })} options={[{ value: "text", label: "Text" }, { value: "number", label: "Number" }, { value: "select", label: "Choice" }, { value: "date", label: "Date" }]} />
        {draft.type === "select" ? <input value={draft.options} placeholder="Choices, comma separated" aria-label="Choices" onChange={(event) => setDraft({ ...draft, options: event.target.value })} /> : null}
        <button type="submit" className="button button-sm" disabled={!draft.name.trim()}>Add field</button>
      </form>
    </Section>
  );
}

const everyOptions = [
  { value: "day", label: "Every day" },
  { value: "weekday", label: "Every weekday" },
  { value: "week", label: "Every week" },
  { value: "2weeks", label: "Every two weeks" },
  { value: "month", label: "Every month" },
];

/** Recurring issues (C6): made on their day when the project is opened. */
export function RecurringSettings({ slug, rules, users }: { slug: string; rules: Recurring[]; users: { id: string; name: string }[] }) {
  const { run } = useAction();
  const blank = { summary: "", every: "week" as Recurring["every"], next: localDay(), assigneeId: "" };
  const [draft, setDraft] = useState(blank);
  const label = (every: string) => everyOptions.find((option) => option.value === every)?.label ?? every;
  return (
    <Section id="recurring" title="Recurring issues" description="Chores that come back: each is made on its day, the next time this project is opened, due that day.">
      <ul className="settings-list">
        {rules.map((rule) => (
          <li key={rule.id}>
            <Icon name="history" size={15} />
            <strong>{rule.summary}</strong>
            <span className="muted">
              {label(rule.every)}, next on {rule.next}
              {rule.assigneeId ? `, for ${users.find((user) => user.id === rule.assigneeId)?.name ?? ""}` : ""}
              {rule.paused ? ", paused" : ""}
            </span>
            <span className="row-tools">
              <button type="button" className="text-button" onClick={() => run(() => saveRecurring(slug, { ...rule, paused: !rule.paused }), rule.paused ? "Resumed." : "Paused.")}>
                {rule.paused ? "Resume" : "Pause"}
              </button>
              <button type="button" className="icon-button small" aria-label={`Delete ${rule.summary}`} onClick={() => run(() => deleteRecurring(slug, rule.id), "Recurring issue removed.")}>
                <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <form
        className="inline-add"
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await run(
            () => saveRecurring(slug, { summary: draft.summary, every: draft.every, next: draft.next, assigneeId: draft.assigneeId || null, type: "task", priority: "medium", labels: [] }),
            "Recurring issue added.",
          );
          if (ok) setDraft(blank);
        }}
      >
        <input value={draft.summary} placeholder="e.g. Update dependencies" aria-label="Recurring issue summary" onChange={(event) => setDraft({ ...draft, summary: event.target.value })} />
        <Select className="mini-select" label="How often" value={draft.every} onChange={(value) => setDraft({ ...draft, every: value as Recurring["every"] })} options={everyOptions} />
        <input type="date" value={draft.next} aria-label="First day" onChange={(event) => setDraft({ ...draft, next: event.target.value })} />
        <Select className="mini-select" label="Assignee" value={draft.assigneeId} onChange={(value) => setDraft({ ...draft, assigneeId: value })} options={[{ value: "", label: "Unassigned" }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
        <button type="submit" className="button button-sm" disabled={!draft.summary.trim()}>
          Add
        </button>
      </form>
    </Section>
  );
}

export function TrashSettings({ slug, items }: { slug: string; items: { id: string; kind: "issue" | "page"; label: string; key?: string; deletedBy: string; deletedAt: string; daysLeft: number }[] }) {
  const { run } = useAction();
  const [emptying, setEmptying] = useState(false);
  return (
    <Section id="trash" title="Trash" description="Deleted issues and pages stay here for 30 days, then go for good. Restore puts them back where they were.">
      {items.length === 0 ? <p className="muted">The Trash is empty.</p> : null}
      <ul className="settings-list">
        {items.map((item) => (
          <li key={item.id}>
            <Icon name={item.kind === "issue" ? "issues" : "file"} size={15} />
            {item.key ? <span className="mono">{item.key}</span> : null}
            <strong>{item.label}</strong>
            <span className="muted">
              Deleted by {item.deletedBy} {formatTimestamp(item.deletedAt)}, {item.daysLeft === 1 ? "1 day left" : `${item.daysLeft} days left`}
            </span>
            <span className="row-tools">
              <button type="button" className="text-button" onClick={() => run(() => restoreFromTrash(slug, [item.id]), `${item.key ?? item.label} restored.`)}>
                Restore
              </button>
              <button type="button" className="text-button danger-text" aria-label={`Delete ${item.key ?? item.label} for good`} onClick={() => run(() => purgeTrash(slug, [item.id]), "Deleted for good.")}>
                Delete for good
              </button>
            </span>
          </li>
        ))}
      </ul>
      {items.length ? (
        emptying ? (
          <span className="confirm" role="alert">
            Delete all {items.length} for good? This can't be undone.
            <button type="button" className="button button-sm button-danger" onClick={async () => { await run(() => purgeTrash(slug, items.map((item) => item.id)), "Trash emptied."); setEmptying(false); }}>
              Empty Trash
            </button>
            <button type="button" className="button button-sm button-ghost" onClick={() => setEmptying(false)}>Keep</button>
          </span>
        ) : (
          <button type="button" className="button button-sm button-ghost danger-text" onClick={() => setEmptying(true)}>
            Empty Trash
          </button>
        )
      ) : null}
    </Section>
  );
}

export function DataSettings({
  slug,
  dataDir,
  isSample,
  desktop,
  backups,
}: {
  slug: string;
  dataDir: string;
  isSample: boolean;
  desktop: boolean;
  backups: { name: string; size: number }[];
}) {
  const { run, pending } = useAction();
  const [folder, setFolder] = useState(dataDir);
  const [restoring, setRestoring] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const everythingFile = useRef<HTMLInputElement>(null);
  /** A chosen "Everything (JSON)" export, waiting for the person to confirm. */
  const [incoming, setIncoming] = useState<{ name: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"reset" | "delete" | null>(null);
  return (
    <Section
      id="data"
      title="Your data"
      description={
        dataDir
          ? "Everything is saved in one file on this machine, with a daily backup kept for two weeks."
          : "Everything is saved in this browser, for this address only, with a daily backup kept for two weeks."
      }
    >
      <div className="data-grid">
        {dataDir ? (
          <div className="data-card">
            <Icon name="hard-drive" size={18} />
            <strong>Saved in</strong>
            <code className="path">{dataDir}</code>
            <span className="muted">workspace.json, plus backups/ and attachments/</span>
          </div>
        ) : (
          // The browser version (apps/app in a tab) keeps its data in IndexedDB.
          <div className="data-card">
            <Icon name="hard-drive" size={18} />
            <strong>Saved in this browser</strong>
            <span className="muted">Clearing this site&apos;s data in the browser deletes it. Export a copy to keep it safe or move it to the desktop app.</span>
          </div>
        )}
        <div className="data-card">
          <Icon name="arrow-right" size={18} style={{ transform: "rotate(90deg)" }} />
          <strong>Export</strong>
          <span className="data-actions">
            <ExportLink className="button button-sm button-ghost" slug={slug} format="json">
              Everything (JSON)
            </ExportLink>
            <ExportLink className="button button-sm button-ghost" slug={slug} format="csv">
              Issues (CSV)
            </ExportLink>
            <ExportLink className="button button-sm button-ghost" slug={slug} format="markdown">
              Markdown folder (.zip, for Obsidian)
            </ExportLink>
          </span>
        </div>
        <div className="data-card">
          <Icon name="arrow-right" size={18} style={{ transform: "rotate(-90deg)" }} />
          <strong>Import issues</strong>
          <span className="muted">From a Jira or Linear CSV export, a Trello board (JSON), GitHub issues (JSON), or a CSV whose first row names the columns: summary, type, priority, status, assignee, points, labels, description, due.</span>
          <input
            ref={file}
            type="file"
            accept=".csv,text/csv,.json,application/json"
            className="sr-only"
            id="csv-import"
            onChange={async (event) => {
              const chosen = event.target.files?.[0];
              if (!chosen) return;
              const form = new FormData();
              form.append("file", chosen);
              const result = await run(() => importIssues(slug, form));
              if (result && result.ok) window.dispatchEvent(new CustomEvent("hermione:toast", { detail: { message: `Imported ${result.value.count} issues from ${result.value.source}.`, tone: "success" } }));
              if (file.current) file.current.value = "";
            }}
          />
          <label htmlFor="csv-import" className="button button-sm button-ghost">{pending ? "Importing…" : "Choose a file"}</label>
        </div>
        <div className="data-card">
          <Icon name="history" size={18} />
          <strong>Restore from an export</strong>
          <span className="muted">Replaces every project with an &ldquo;Everything (JSON)&rdquo; file, say from another Mac or the browser version.</span>
          <input
            ref={everythingFile}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            id="everything-import"
            onChange={async (event) => {
              const chosen = event.target.files?.[0];
              if (chosen) setIncoming({ name: chosen.name, text: await chosen.text() });
              if (everythingFile.current) everythingFile.current.value = "";
            }}
          />
          {incoming ? (
            <span className="confirm">
              Replace everything with {incoming.name}? What you have now is kept as a backup first.
              <button
                type="button"
                className="button button-sm button-danger"
                onClick={async () => {
                  const ok = await run(() => importEverything(incoming.text));
                  if (ok) {
                    setIncoming(null);
                    // Projects may have new addresses: start again from the one last opened.
                    window.location.assign("/app");
                  }
                }}
              >
                Replace
              </button>
              <button type="button" className="button button-sm button-ghost" onClick={() => setIncoming(null)}>Cancel</button>
            </span>
          ) : (
            <label htmlFor="everything-import" className="button button-sm button-ghost">Choose a JSON file</label>
          )}
        </div>
      </div>
      {desktop ? (
        <div className="data-card wide">
          <strong>Keep the workspace somewhere else</strong>
          <span className="muted">
            Point Hermione at a folder in iCloud Drive or Dropbox to have it on every Mac. The files are copied there; restart Hermione to start using it.
          </span>
          <div className="inline-add">
            <input value={folder} onChange={(event) => setFolder(event.target.value)} aria-label="Folder for the workspace" />
            <button type="button" className="button button-sm button-ghost" onClick={() => setFolder("~/Library/Mobile Documents/com~apple~CloudDocs/Hermione")}>
              Use iCloud Drive
            </button>
            <button
              type="button"
              className="button button-sm"
              onClick={async () => {
                const result = await run(() => moveDataFolder(folder));
                if (result && result.ok) {
                  window.dispatchEvent(
                    new CustomEvent("hermione:toast", {
                      detail: { message: result.value.reused ? "Found a workspace there. Restart Hermione to open it." : "Copied. Restart Hermione to use the new folder.", tone: "success", duration: 9000 },
                    }),
                  );
                }
              }}
            >
              Use this folder
            </button>
          </div>
          <button type="button" className="text-button" onClick={() => run(() => useDefaultDataFolder(), "Back to the app's own folder after a restart.")}>
            Go back to the default folder
          </button>
        </div>
      ) : null}
      <div className="data-card wide">
        <strong>Daily backups</strong>
        <span className="muted">The first change each day copies the file into backups/. The last fourteen days are kept.</span>
        {backups.length ? (
          <ul className="backup-list">
            {backups.map((backup) => (
              <li key={backup.name}>
                <code>{backup.name.replace("workspace-", "").replace(".json", "")}</code>
                <span className="muted">{Math.max(1, Math.round(backup.size / 1024))} KB</span>
                {restoring === backup.name ? (
                  <span className="confirm">
                    Replace everything with this backup? The current file is kept as a backup first.
                    <button type="button" className="button button-sm button-danger" onClick={async () => { const ok = await run(() => restoreBackup(backup.name), "Backup restored."); if (ok) setRestoring(null); }}>Restore</button>
                    <button type="button" className="button button-sm button-ghost" onClick={() => setRestoring(null)}>Cancel</button>
                  </span>
                ) : (
                  <button type="button" className="text-button" onClick={() => setRestoring(backup.name)}>Restore</button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <span className="muted">No backups yet. One is made the first time you change something today.</span>
        )}
      </div>
      <div className="danger-zone">
        <h3>Danger zone</h3>
        {isSample ? (
          confirm === "reset" ? (
            <span className="confirm">
              Put the sample back the way it ships? Your changes to it are lost (a backup stays in backups/).
              <button type="button" className="button button-sm button-danger" onClick={() => run(() => resetSampleWorkspace(slug))}>Reset</button>
              <button type="button" className="button button-sm button-ghost" onClick={() => setConfirm(null)}>Keep my changes</button>
            </span>
          ) : (
            <button type="button" className="button button-ghost danger-text" onClick={() => setConfirm("reset")}>Reset the sample workspace</button>
          )
        ) : null}
        {confirm === "delete" ? (
          <span className="confirm">
            Delete this whole project — issues, pages and history? This can't be undone from inside the app.
            <button type="button" className="button button-sm button-danger" onClick={() => run(() => removeWorkspace(slug))}>Delete project</button>
            <button type="button" className="button button-sm button-ghost" onClick={() => setConfirm(null)}>Keep it</button>
          </span>
        ) : (
          <button type="button" className="button button-ghost danger-text" onClick={() => setConfirm("delete")}>Delete this project</button>
        )}
      </div>
    </Section>
  );
}
