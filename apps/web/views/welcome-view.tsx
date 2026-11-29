import { Welcome } from "@/components/welcome";
import type { Profile } from "@hermione/core";

/** First run: who you are and how Hermione looks. Shared by the Next.js page and the Vite app. */
export function WelcomeView({ profile }: { profile: Profile | null }) {
  return (
    <div className="landing welcome-page">
      <div className="landing-bg" aria-hidden="true">
      </div>
      <Welcome initial={profile} />
    </div>
  );
}
