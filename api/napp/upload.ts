import JSZip from "jszip";
import { createHash } from "node:crypto";
import { validateManifest, isSafePackagePath } from "../../src/napp/manifest";

const API = "https://api.github.com";
const REPO = process.env.NAPP_REPOSITORY || "kallxbussines23/OperasiSystem";
const BRANCH = process.env.NAPP_BRANCH || "main";
const TOKEN = process.env.NAPP_UPLOAD_TOKEN;
const UPLOAD_KEY = process.env.NAPP_UPLOAD_KEY;
const MAX_BYTES = 4 * 1024 * 1024;

async function readBody(req: any): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > MAX_BYTES) throw new Error("Paket melebihi batas upload server 4 MB.");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

async function github(path: string, init: RequestInit = {}) {
  const response = await fetch(`${API}/repos/${REPO}/contents/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`GitHub API ${response.status}: ${detail.slice(0, 240)}`);
  }
  return response.json() as Promise<any>;
}

async function putFile(path: string, content: string, message: string, sha?: string) {
  return github(path, {
    method: "PUT",
    body: JSON.stringify({ message, content, branch: BRANCH, ...(sha ? { sha } : {}) })
  });
}

export const config = { api: { bodyParser: false } };

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Origin", process.env.NAPP_ALLOWED_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-NAPP-Upload-Key");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
  if (!TOKEN || !UPLOAD_KEY) return res.status(503).json({ error: "Upload API belum dikonfigurasi." });
  if (req.headers["x-napp-upload-key"] !== UPLOAD_KEY) return res.status(401).json({ error: "Developer upload key tidak valid." });

  try {
    const archive = await readBody(req);
    if (!archive.length) return res.status(400).json({ error: "File .napp kosong." });
    const zip = await JSZip.loadAsync(archive, { checkCRC32: true, createFolders: false });
    const entries = Object.values(zip.files).filter((entry) => !entry.dir);
    if (entries.length > 200) return res.status(400).json({ error: "Paket melebihi batas 200 file." });
    let expanded = 0;
    for (const entry of entries) {
      if (!isSafePackagePath(entry.name)) return res.status(400).json({ error: "Paket memiliki path file tidak aman." });
      const data = await entry.async("uint8array");
      expanded += data.byteLength;
      if (data.byteLength > 25 * 1024 * 1024 || expanded > 100 * 1024 * 1024) {
        return res.status(400).json({ error: "Ukuran hasil ekstraksi paket terlalu besar." });
      }
    }
    const manifestFile = zip.file("manifest.json");
    if (!manifestFile || !zip.file("app/app.html")) return res.status(400).json({ error: "manifest.json atau app/app.html tidak ditemukan." });
    const rawManifest = JSON.parse(await manifestFile.async("string"));
    const validation = validateManifest(rawManifest);
    if (!validation.manifest) return res.status(400).json({ error: "Manifest tidak valid.", issues: validation.issues });
    const manifest = validation.manifest;
    const developer = typeof rawManifest.developer === "string" ? rawManifest.developer.slice(0, 80) : "Independent developer";
    const offlineSupport = rawManifest.offlineSupport === true;
    const networkAccess = ["none", "optional", "required"].includes(rawManifest.networkAccess) ? rawManifest.networkAccess : (rawManifest.networkRequired === true ? "required" : "none");
    const networkRequired = networkAccess === "required";

    const packagePath = `NAPP/${manifest.id}/${manifest.version}.napp`;
    const digest = createHash("sha256").update(archive).digest("hex");
    let existingPackage: any;
    try { existingPackage = await github(packagePath); } catch { existingPackage = undefined; }
    await putFile(packagePath, archive.toString("base64"), `Publish ${manifest.id} ${manifest.version}`, existingPackage?.sha);

    let catalog: any = { schemaVersion: 1, updatedAt: null, apps: [] };
    let catalogSha: string | undefined;
    try {
      const current = await github("NAPP/catalog.json");
      catalogSha = current.sha;
      catalog = JSON.parse(Buffer.from(current.content, "base64").toString("utf8"));
    } catch { /* first publish */ }
    const entry = {
      id: manifest.id, name: manifest.name, version: manifest.version,
      description: manifest.description || "", developer,
      packagePath, sha256: digest, size: archive.length,
      offlineSupport, networkRequired, networkAccess,
      permissions: manifest.permissions, publishedAt: new Date().toISOString()
    };
    catalog.apps = (catalog.apps || []).filter((item: any) => !(item.id === entry.id && item.version === entry.version));
    catalog.apps.unshift(entry);
    catalog.updatedAt = new Date().toISOString();
    await putFile("NAPP/catalog.json", Buffer.from(JSON.stringify(catalog, null, 2) + "\n").toString("base64"), `Update Global NAPP catalog: ${manifest.id}`, catalogSha);
    return res.status(201).json({ ok: true, app: entry });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : "Upload gagal." });
  }
}
