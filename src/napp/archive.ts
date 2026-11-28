import JSZip from "jszip";
import { isSafePackagePath, validateManifest } from "./manifest";
import type { NappIssue, ValidatedNapp } from "./types";

export interface NappArchiveLimits {
  maxArchiveBytes: number;
  maxExpandedBytes: number;
  maxFiles: number;
  maxFileBytes: number;
}

const DEFAULT_LIMITS: NappArchiveLimits = {
  maxArchiveBytes: 50 * 1024 * 1024,
  maxExpandedBytes: 100 * 1024 * 1024,
  maxFiles: 200,
  maxFileBytes: 25 * 1024 * 1024
};

export class NappArchiveError extends Error {
  constructor(message: string, public readonly issues: NappIssue[] = []) {
    super(message);
    this.name = "NappArchiveError";
  }
}

export async function inspectNappArchive(
  archive: Blob,
  limits: Partial<NappArchiveLimits> = {}
): Promise<ValidatedNapp> {
  const config = { ...DEFAULT_LIMITS, ...limits };
  if (archive.size === 0 || archive.size > config.maxArchiveBytes) {
    throw new NappArchiveError("Archive is empty or exceeds the compressed size limit.", [
      { code: "archive.size", message: `Maximum archive size is ${config.maxArchiveBytes} bytes.` }
    ]);
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(archive, { checkCRC32: true, createFolders: false });
  } catch {
    throw new NappArchiveError("The file is not a readable NAPP ZIP archive.", [
      { code: "archive.invalid", message: "ZIP parsing or CRC validation failed." }
    ]);
  }

  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  if (entries.length > config.maxFiles) {
    throw new NappArchiveError("Archive contains too many files.");
  }

  const seen = new Set<string>();
  let expandedBytes = 0;
  for (const entry of entries) {
    const originalPath = (entry as JSZip.JSZipObject & { unsafeOriginalName?: string }).unsafeOriginalName ?? entry.name;
    if (!isSafePackagePath(originalPath) || !isSafePackagePath(entry.name) || originalPath.startsWith("__MACOSX/")) {
      throw new NappArchiveError("Archive contains an unsafe or unsupported path.", [
        { code: "archive.path", message: "Unsafe archive entry path.", path: originalPath }
      ]);
    }
    if (seen.has(entry.name)) {
      throw new NappArchiveError("Archive contains duplicate file paths.", [
        { code: "archive.duplicate", message: "Duplicate archive entry.", path: entry.name }
      ]);
    }
    seen.add(entry.name);
    const uncompressedSize = (entry as JSZip.JSZipObject & { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    if (uncompressedSize > config.maxFileBytes) {
      throw new NappArchiveError("A file exceeds the per-file size limit.", [
        { code: "archive.file-size", message: "File exceeds the size limit.", path: entry.name }
      ]);
    }
    expandedBytes += uncompressedSize;
    if (expandedBytes > config.maxExpandedBytes) {
      throw new NappArchiveError("Archive exceeds the expanded size limit.");
    }
  }

  const manifestEntry = zip.file("manifest.json");
  const appEntry = zip.file("app/app.html");
  if (!manifestEntry || !appEntry) {
    throw new NappArchiveError("NAPP must include manifest.json and app/app.html.");
  }

  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(await manifestEntry.async("string"));
  } catch {
    throw new NappArchiveError("manifest.json is not valid JSON.", [
      { code: "manifest.json", message: "Could not parse manifest.json." }
    ]);
  }

  const validation = validateManifest(rawManifest);
  if (!validation.manifest) {
    throw new NappArchiveError("NAPP manifest validation failed.", validation.issues);
  }

  const manifest = validation.manifest;
  if (!seen.has(manifest.entry)) {
    throw new NappArchiveError("The manifest entry file does not exist.", [
      { code: "manifest.entry.missing", message: "Entry file was not found.", path: manifest.entry }
    ]);
  }
  if (manifest.icon && !seen.has(manifest.icon)) {
    throw new NappArchiveError("The manifest icon file does not exist.", [
      { code: "manifest.icon.missing", message: "Icon file was not found.", path: manifest.icon }
    ]);
  }

  const files = await Promise.all(entries.map(async (entry) => {
    const blob = await entry.async("blob");
    return { path: entry.name, blob, size: blob.size };
  }));

  return { manifest, files, archiveSize: archive.size };
}
