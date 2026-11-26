import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { planStatus } from "@/app/plan-actions";
import { dataDir, listBackups, readAssistantConfig, readProfile } from "@/lib/local-store";
import { modelsView } from "@/lib/models";
import { sectionIds, SettingsView, type SettingsData } from "@/views/settings-view";

export const metadata: Metadata = { title: "Settings" };

function runtimeVersion(): string | null {
  const resources = process.env.HERMIONE_RESOURCES;
  if (!resources) return null;
  try {
    return readFileSync(/* turbopackIgnore: true */ path.join(resources, "llama", "VERSION"), "utf8").trim() || null;
  } catch {
    return null;
  }
}

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ workspace: string }>; searchParams: Promise<{ section?: string }> }) {
  const { workspace: slug } = await params;
  const requested = (await searchParams).section ?? "you";
  const section = sectionIds.includes(requested) ? requested : "you";
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const data: SettingsData = { dataDir, desktop: Boolean(process.env.HERMIONE_CONFIG_DIR), version: process.env.HERMIONE_VERSION ?? null, llama: section === "about" ? runtimeVersion() : null };
  if (section === "you") data.profile = await readProfile();
  if (section === "plan" || section === "assistant") data.plan = await planStatus();
  if (section === "assistant") data.assistant = { config: await readAssistantConfig(), models: await modelsView() };
  if (section === "data") data.backups = await listBackups();
  return <SettingsView workspace={workspace} section={section} data={data} />;
}
