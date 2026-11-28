import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { inspectNappArchive, NappArchiveError } from "./archive";

async function createValidArchive(): Promise<Blob> {
  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify({
    id: "com.example.demo",
    name: "Demo",
    version: "1.0.0",
    entry: "app/app.html",
    icon: "icon_512x512.png",
    permissions: []
  }));
  zip.file("app/app.html", "<main>Demo</main>");
  zip.file("icon_512x512.png", new Uint8Array([137, 80, 78, 71]));
  return zip.generateAsync({ type: "blob" });
}

describe("NAPP archive inspection", () => {
  it("reads a valid package and returns its files", async () => {
    const result = await inspectNappArchive(await createValidArchive());
    expect(result.manifest.name).toBe("Demo");
    expect(result.files.map((file) => file.path)).toContain("app/app.html");
  });

  it("rejects a ZIP without the required app entry", async () => {
    const zip = new JSZip();
    zip.file("manifest.json", JSON.stringify({
      id: "com.example.demo",
      name: "Demo",
      version: "1.0.0",
      entry: "app/app.html",
      permissions: []
    }));
    const archive = await zip.generateAsync({ type: "blob" });
    await expect(inspectNappArchive(archive)).rejects.toBeInstanceOf(NappArchiveError);
  });
});
