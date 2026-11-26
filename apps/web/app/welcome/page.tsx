import type { Metadata } from "next";
import { Welcome } from "@/components/welcome";
import { readProfile } from "@/lib/local-store";

export const metadata: Metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

export default async function WelcomePage() {
  const profile = await readProfile();
  return (
    <div className="landing welcome-page">
      <div className="landing-bg" aria-hidden="true">
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
        <span className="grid-mask" />
      </div>
      <Welcome initial={profile} />
    </div>
  );
}
