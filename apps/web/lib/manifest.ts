import path from "node:path";
import { licensePublicKeys, nodeVerify } from "./license";

export type ModelInfo = {
  id: string;
  name: string;
  detail: string;
  /** "ai" does app actions; "ai-web" was also trained to search the web. */
  kind: "ai" | "ai-web";
  file: string;
  url: string;
  /** Bytes, for the progress bar and the disk check. */
  size: number;
  /** Checked after download when known. */
  sha256?: string;
  /** The base model's licence, shown in Settings. */
  license: string;
  /** Memory the Mac needs to run it comfortably, in GB. */
  minMemoryGb: number;
  /** Shown as recommended when it fits. */
  recommended?: boolean;
};

export type Manifest = { version: 1; updated: string; models: ModelInfo[] };

/** A manifest is `{ body, signature }`: body is base64url JSON signed with the licence key. */
export function readSignedManifest(text: string, keys = licensePublicKeys): Manifest | null {
  try {
    const { body, signature } = JSON.parse(text) as { body: string; signature: string };
    if (!nodeVerify(body, signature, keys)) return null;
    const manifest = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Manifest;
    if (manifest.version !== 1 || !Array.isArray(manifest.models)) return null;
    // Only https downloads and plain file names.
    manifest.models = manifest.models.filter((model) => model.url.startsWith("https://") && model.file === path.basename(model.file));
    return manifest;
  } catch {
    return null;
  }
}

