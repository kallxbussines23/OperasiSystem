import {
  NAPP_FORMAT_VERSION,
  type NappManifest,
  type NappPermission,
  type NappIssue
} from "./types";

const ID_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const ALLOWED_PERMISSIONS = new Set<NappPermission>([
  "storage",
  "notifications",
  "media",
  "clipboard-read",
  "clipboard-write"
]);

export function isSafePackagePath(path: string): boolean {
  if (!path || path.startsWith("/") || path.startsWith("\\")) return false;
  if (path.includes("\\") || path.includes("\0")) return false;
  if (/^[a-zA-Z]:/.test(path)) return false;
  const segments = path.split("/");
  return segments.every((segment) =>
    segment.length > 0 && segment !== "." && segment !== ".."
  );
}

export function validateManifest(input: unknown): {
  manifest?: NappManifest;
  issues: NappIssue[];
} {
  const issues: NappIssue[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { issues: [{ code: "manifest.type", message: "manifest.json must contain a JSON object." }] };
  }

  const value = input as Record<string, unknown>;
  const requiredString = (key: string, max: number): string | undefined => {
    const candidate = value[key];
    if (typeof candidate !== "string" || !candidate.trim() || candidate.length > max) {
      issues.push({ code: `manifest.${key}`, message: `"${key}" must be a non-empty string of at most ${max} characters.` });
      return undefined;
    }
    return candidate.trim();
  };

  const id = requiredString("id", 128);
  const name = requiredString("name", 64);
  const version = requiredString("version", 64);
  const entry = requiredString("entry", 240);
  const description = value.description === undefined ? undefined : requiredString("description", 280);
  const icon = value.icon === undefined ? undefined : requiredString("icon", 240);
  const developer = value.developer === undefined ? undefined : requiredString("developer", 80);
  const offlineSupport = value.offlineSupport;
  const networkRequired = value.networkRequired;
  const networkAccess = value.networkAccess;
  if (offlineSupport !== undefined && typeof offlineSupport !== "boolean") issues.push({ code: "manifest.offlineSupport.type", message: "offlineSupport must be a boolean." });
  if (networkRequired !== undefined && typeof networkRequired !== "boolean") issues.push({ code: "manifest.networkRequired.type", message: "networkRequired must be a boolean." });
  if (networkAccess !== undefined && !["none", "optional", "required"].includes(String(networkAccess))) issues.push({ code: "manifest.networkAccess.value", message: "networkAccess must be none, optional, or required." });
  if (offlineSupport === true && (networkRequired === true || networkAccess === "required")) issues.push({ code: "manifest.network.conflict", message: "An offline-ready app cannot require network access for its core features." });

  if (id && !ID_PATTERN.test(id)) {
    issues.push({ code: "manifest.id.format", message: "App id must use lowercase reverse-domain-style segments." });
  }
  if (version && !VERSION_PATTERN.test(version)) {
    issues.push({ code: "manifest.version.format", message: "Version must use semantic version format, such as 1.0.0." });
  }
  if (entry && (!isSafePackagePath(entry) || !entry.startsWith("app/"))) {
    issues.push({ code: "manifest.entry.path", message: "Entry must be a safe path inside the app/ directory." });
  }
  if (icon && !isSafePackagePath(icon)) {
    issues.push({ code: "manifest.icon.path", message: "Icon path must be a safe relative archive path." });
  }

  const rawPermissions = value.permissions ?? [];
  const permissions: NappPermission[] = [];
  if (!Array.isArray(rawPermissions)) {
    issues.push({ code: "manifest.permissions.type", message: "permissions must be an array." });
  } else {
    for (const permission of rawPermissions) {
      if (typeof permission !== "string" || !ALLOWED_PERMISSIONS.has(permission as NappPermission)) {
        issues.push({ code: "manifest.permissions.unknown", message: `Unsupported permission: ${String(permission)}.` });
      } else if (!permissions.includes(permission as NappPermission)) {
        permissions.push(permission as NappPermission);
      }
    }
  }

  const formatVersion = value.formatVersion;
  if (formatVersion !== undefined && formatVersion !== NAPP_FORMAT_VERSION) {
    issues.push({ code: "manifest.formatVersion", message: `Only NAPP format version ${NAPP_FORMAT_VERSION} is supported.` });
  }

  if (issues.length || !id || !name || !version || !entry) return { issues };
  return {
    manifest: {
      id, name, version, entry, permissions,
      ...(description ? { description } : {}),
      ...(icon ? { icon } : {}),
      ...(developer ? { developer } : {}),
      ...(offlineSupport === undefined ? {} : { offlineSupport: offlineSupport as boolean }),
      ...(networkRequired === undefined ? {} : { networkRequired: networkRequired as boolean }),
      ...(networkAccess === undefined ? {} : { networkAccess: networkAccess as "none" | "optional" | "required" }),
      ...(formatVersion === undefined ? {} : { formatVersion: NAPP_FORMAT_VERSION })
    },
    issues
  };
}
