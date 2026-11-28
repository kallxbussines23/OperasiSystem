export const NAPP_FORMAT_VERSION = 1 as const;

export type NappPermission =
  | "storage"
  | "notifications"
  | "media"
  | "clipboard-read"
  | "clipboard-write";

export interface NappManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  developer?: string;
  entry: string;
  icon?: string;
  permissions: NappPermission[];
  offlineSupport?: boolean;
  networkRequired?: boolean;
  networkAccess?: "none" | "optional" | "required";
  formatVersion?: number;
}

export interface NappFile {
  path: string;
  blob: Blob;
  size: number;
}

export interface ValidatedNapp {
  manifest: NappManifest;
  files: NappFile[];
  archiveSize: number;
}

export interface InstalledNapp {
  id: string;
  name: string;
  version: string;
  description?: string;
  icon?: Blob;
  manifest: NappManifest;
  files: NappFile[];
  installedAt: number;
  updatedAt: number;
}

export interface NappIssue {
  code: string;
  message: string;
  path?: string;
}
