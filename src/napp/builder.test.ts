import { describe, expect, it } from "vitest";
import { validateManifest } from "./manifest";

describe("NAPP build manifest gate", () => {
  it("accepts the required manifest fields for a build", () => {
    const result = validateManifest({ id: "com.example.notes", name: "Notes", version: "1.0.0", entry: "app/app.html", permissions: [] });
    expect(result.manifest?.entry).toBe("app/app.html");
    expect(result.issues).toHaveLength(0);
  });
  it("rejects an entry outside app/", () => {
    const result = validateManifest({ id: "com.example.notes", name: "Notes", version: "1.0.0", entry: "../index.html", permissions: [] });
    expect(result.manifest).toBeUndefined();
  });
});
