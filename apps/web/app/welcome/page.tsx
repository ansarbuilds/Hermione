import type { Metadata } from "next";
import { readProfile } from "@/lib/local-store";
import { WelcomeView } from "@/views/welcome-view";

export const metadata: Metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

export default async function WelcomePage() {
  return <WelcomeView profile={await readProfile()} />;
}
