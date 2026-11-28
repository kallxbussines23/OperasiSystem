import { describe, expect, it } from "vitest";
import { isSafePackagePath, validateManifest } from "./manifest";

describe("NAPP manifest validation", () => {
  it("accepts a valid minimal manifest", () => {
    const result = validateManifest({
      id: "com.example.notes",
      name: "Notes",
      version: "1.0.0",
      entry: "app/app.html",
      permissions: []
    });
    expect(result.manifest?.id).toBe("com.example.notes");
    expect(result.issues).toHaveLength(0);
  });

  it("accepts hybrid apps with optional network access", () => {
    const result = validateManifest({
      id: "com.example.hybrid", name: "Hybrid", version: "1.0.0",
      entry: "app/app.html", permissions: [], offlineSupport: true, networkAccess: "optional"
    });
    expect(result.manifest?.networkAccess).toBe("optional");
    expect(result.issues).toHaveLength(0);
  });

  it("rejects offline apps that require network access", () => {
    const result = validateManifest({
      id: "com.example.online", name: "Online", version: "1.0.0",
      entry: "app/app.html", permissions: [], offlineSupport: true, networkAccess: "required"
    });
    expect(result.manifest).toBeUndefined();
    expect(result.issues.some((issue) => issue.code === "manifest.network.conflict")).toBe(true);
  });

  it("rejects traversal paths", () => {
    expect(isSafePackagePath("../secret.txt")).toBe(false);
    expect(isSafePackagePath("app/../../secret.txt")).toBe(false);
    expect(isSafePackagePath("/root.txt")).toBe(false);
  });

  it("rejects unknown permissions", () => {
    const result = validateManifest({
      id: "com.example.notes",
      name: "Notes",
      version: "1.0.0",
      entry: "app/app.html",
      permissions: ["camera-everything"]
    });
    expect(result.manifest).toBeUndefined();
    expect(result.issues.some((issue) => issue.code === "manifest.permissions.unknown")).toBe(true);
  });
});
