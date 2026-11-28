import { inspectNappArchive } from "./archive";
import { appStore } from "../storage/appStore";
import type { InstalledNapp } from "./types";

export async function installNapp(archive: Blob): Promise<InstalledNapp> {
  const validated = await inspectNappArchive(archive);
  const now = Date.now();
  const iconFile = validated.manifest.icon
    ? validated.files.find((file) => file.path === validated.manifest.icon)
    : undefined;

  const existing = await appStore.get(validated.manifest.id);
  const installed: InstalledNapp = {
    id: validated.manifest.id,
    name: validated.manifest.name,
    version: validated.manifest.version,
    ...(validated.manifest.description ? { description: validated.manifest.description } : {}),
    ...(iconFile ? { icon: iconFile.blob } : {}),
    manifest: validated.manifest,
    files: validated.files,
    installedAt: existing?.installedAt ?? now,
    updatedAt: now
  };

  await appStore.install(installed);
  return installed;
}
