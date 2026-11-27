import { DiagnosticsPanel } from "./diagnostics-panel";
import { SpotlightSetting } from "./spotlight-setting";
import { Icon } from "./icons";

const repo = "https://github.com/ansarbuilds/Hermione";

/** Open-source software inside Hermione, with the licences their terms ask us to show. */
const credits: { name: string; what: string; license: string; url: string }[] = [
  { name: "Tauri", what: "The Mac window and menus", license: "MIT or Apache-2.0", url: "https://tauri.app" },
  { name: "React", what: "The interface", license: "MIT", url: "https://react.dev" },
  { name: "TanStack Router", what: "Moving between pages", license: "MIT", url: "https://tanstack.com/router" },
  { name: "Vite", what: "Builds the app", license: "MIT", url: "https://vite.dev" },
  { name: "llama.cpp", what: "Runs Hermione AI on your Mac", license: "MIT", url: "https://github.com/ggml-org/llama.cpp" },
  { name: "Qwen3.5 and Qwen3", what: "The base models Hermione AI is trained from", license: "Apache-2.0", url: "https://huggingface.co/Qwen" },
  { name: "Inter", what: "Typeface", license: "SIL Open Font License 1.1", url: "https://rsms.me/inter" },
  { name: "IBM Plex Sans and Mono", what: "Typefaces", license: "SIL Open Font License 1.1", url: "https://www.ibm.com/plex" },
  { name: "Instrument Serif", what: "Typeface", license: "SIL Open Font License 1.1", url: "https://fonts.google.com/specimen/Instrument+Serif" },
];

/** `version` is the app's, `llama` the bundled model runtime's (null when running from source). */
export function AboutSettings({ dataDir, version, llama }: { dataDir: string; version: string | null; llama: string | null }) {
  return (
    <section className="settings-section" id="about" aria-labelledby="about-title">
      <div className="settings-intro">
        <h2 id="about-title">About Hermione</h2>
        <p className="muted">Issues, boards, sprints and pages that live on your Mac. Open source under the Apache License 2.0.</p>
      </div>
      <div className="settings-body">
        <dl className="about-facts">
          <div>
            <dt>Version</dt>
            <dd>{version ? version : "Development build (running from source)"}</dd>
          </div>
          <div>
            <dt>Model runtime</dt>
            <dd>{llama ? `llama.cpp ${llama}, bundled` : "Not bundled in this build"}</dd>
          </div>
          <div>
            <dt>Data folder</dt>
            <dd>
              <code>{dataDir}</code>
            </dd>
          </div>
        </dl>
        <div className="about-links">
          <a className="button button-sm button-ghost" href={repo} target="_blank" rel="noreferrer">
            <Icon name="book" size={14} /> Source code
          </a>
          <a className="button button-sm button-ghost" href={`${repo}/blob/main/docs/user-guide.md`} target="_blank" rel="noreferrer">
            User guide
          </a>
          <a className="button button-sm button-ghost" href={`${repo}/issues`} target="_blank" rel="noreferrer">
            Report a problem
          </a>
        </div>
        <DiagnosticsPanel />
        <h3 className="about-heading">Made with open-source software</h3>
        <ul className="settings-list about-credits">
          {credits.map((item) => (
            <li key={item.name}>
              <span>
                <a href={item.url} target="_blank" rel="noreferrer">
                  <strong>{item.name}</strong>
                </a>{" "}
                <span className="muted">{item.what}</span>
              </span>
              <span className="chip">{item.license}</span>
            </li>
          ))}
        </ul>
        <p className="muted about-note">
          “Hermione” and the Hermione logo identify the official app. The code is yours to use, change and share under its licence; forks should use their own name.
        </p>
      </div>
    </section>
  );
}

/** Exactly what leaves this Mac, and when. */
const flows: { what: string; when: string; goes: string; data: string }[] = [
  { what: "Your projects, issues and pages", when: "Never", goes: "Nowhere: they stay in your data folder", data: "None" },
  { what: "The assistant (⌘J)", when: "Never, with the built-in engine or Hermione AI", goes: "Runs on this Mac", data: "None" },
  { what: "Web answers (Pro, if you turn them on)", when: "When you ask something that needs the web", goes: "Your SearXNG server or Brave Search, then the pages it reads", data: "The search words and page addresses. Never project data" },
  { what: "Model download (Pro)", when: "When you click Download, and a daily check for new models", goes: "GitHub and Hugging Face", data: "A normal file download" },
  { what: "Sync between your devices", when: "Only if you turn it on", goes: "Your other devices over Wi-Fi, and the relay you chose", data: "Your changes and attachments, end-to-end encrypted: the relay can't read them, only their size and timing" },
  { what: "Spotlight (Mac app)", when: "While “Show in Spotlight” is on", goes: "The Spotlight index on this Mac", data: "Issue keys, titles and the start of descriptions and pages. Nothing leaves the Mac" },
  { what: "Update check", when: "When you choose Check for Updates", goes: "GitHub", data: "The app version" },
  { what: "Diagnostics", when: "Only when you copy them and paste them somewhere", goes: "Wherever you paste them", data: "Version, system, counts and the error log. No project text" },
  { what: "Your own model server", when: "If you set one up", goes: "The address you chose, usually this Mac", data: "Your request and project context" },
];

export function PrivacySettings() {
  return (
    <section className="settings-section" id="privacy" aria-labelledby="privacy-title">
      <div className="settings-intro">
        <h2 id="privacy-title">Privacy</h2>
        <p className="muted">Hermione has no account, no analytics and no tracking. Here is everything that ever leaves this Mac.</p>
      </div>
      <div className="settings-body">
        <div className="privacy-table" role="table" aria-label="What leaves this Mac">
          <div role="row" className="privacy-row privacy-head">
            <span role="columnheader">What</span>
            <span role="columnheader">When</span>
            <span role="columnheader">Where to</span>
            <span role="columnheader">What&apos;s sent</span>
          </div>
          {flows.map((flow) => (
            <div role="row" className="privacy-row" key={flow.what}>
              <span role="cell">
                <strong>{flow.what}</strong>
              </span>
              <span role="cell">{flow.when}</span>
              <span role="cell">{flow.goes}</span>
              <span role="cell" className="muted">
                {flow.data}
              </span>
            </div>
          ))}
        </div>
        <SpotlightSetting />
        <p className="muted">
          Back up or move everything from <strong>Your data</strong>. Deleting the data folder removes every trace of your work.
        </p>
      </div>
    </section>
  );
}
