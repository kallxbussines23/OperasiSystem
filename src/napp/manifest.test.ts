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
