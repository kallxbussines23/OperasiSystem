import JSZip from "jszip";
import { createHash } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { getAuth } from "firebase-admin/auth";

const OWNER = "kallxbussines23";
const REPO = "OperasiSystem";
const BRANCH = "main";
const API_ROOT = `https://api.github.com/repos/${OWNER}/${REPO}/contents`;
const RAW_ROOT = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/`;
const DATABASE_URL = process.env.FIREBASE_DATABASE_URL || "https://nexos-5ca09-default-rtdb.asia-southeast1.firebasedatabase.app";

function send(res, status, payload) { res.status(status).json(payload); }
function sameOrigin(req) {
  const origin = req.headers.origin, host = req.headers.host;
  if (!origin || !host) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}
function safeId(value) { return typeof value === "string" && /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(value); }
function safeVersion(value) { return typeof value === "string" && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value); }
// Firebase RTDB keys cannot contain dots or other reserved path characters.
function rtdbKey(value) { return String(value).replace(/[.#$\[\]/]/g, "_"); }
function rtdb() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64
    ? Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8") : "");
  if (!raw) throw new Error("Tambahkan FIREBASE_SERVICE_ACCOUNT di Vercel Environment Variables.");
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); } catch { throw new Error("FIREBASE_SERVICE_ACCOUNT bukan JSON Service Account yang valid."); }
  const app = getApps().find(item => item.name === "nexos-rtdb") ||
    initializeApp({ credential: cert(serviceAccount), databaseURL: DATABASE_URL }, "nexos-rtdb");
  return getDatabase(app);
}
async function verifiedDeveloper(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) throw new Error("Login Developer Dashboard diperlukan untuk publish.");
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 ? Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8") : "");
  const serviceAccount = JSON.parse(raw);
  const app = getApps().find(item => item.name === "nexos-auth") || initializeApp({ credential: cert(serviceAccount), databaseURL: DATABASE_URL }, "nexos-auth");
  const user = await getAuth(app).verifyIdToken(header.slice(7));
  if (!user.email || !user.email_verified) throw new Error("Verifikasi email developer diperlukan.");
  return user;
}
async function savePackageUrl(id, version, record) {
  if (!safeId(id) || !safeVersion(version)) throw new Error("ID atau versi package tidak valid untuk Firebase.");
  await rtdb().ref(`nappPackages/${rtdbKey(id)}/${rtdbKey(version)}`).set({
    url: record.url,
    sha256: record.sha256 || null,
    size: record.size || null,
    updatedAt: new Date().toISOString()
  });
}
async function github(path, token, options = {}) {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${API_ROOT}/${encoded}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(options.headers || {}) }
  });
  if (response.status === 404) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || `GitHub API error ${response.status}`);
  return data;
}
async function writeCatalog(file, catalog, token) {
  const bytes = Buffer.from(JSON.stringify(catalog, null, 2) + "\n", "utf8");
  return github("NAPP/catalog.json", token, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Update Global NAPP catalog metadata", content: bytes.toString("base64"), branch: BRANCH, ...(file?.sha ? { sha: file.sha } : {}) })
  });
}
async function validatePackage(bytes) {
  if (!bytes.length || bytes.length > 50 * 1024 * 1024) throw new Error("Paket kosong atau melebihi batas 50 MB.");
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true, createFolders: false });
  const manifestFile = zip.file("manifest.json");
  if (!manifestFile) throw new Error("manifest.json tidak ditemukan di root paket.");
  const manifest = JSON.parse(await manifestFile.async("string"));
  const { id, name, version, entry } = manifest || {};
  if (!safeId(id) || typeof name !== "string" || !name.trim() || name.length > 64 ||
      !safeVersion(version) || typeof entry !== "string" || !entry.startsWith("app/") ||
      entry.split("/").some(part => !part || part === "." || part === "..") || !zip.file(entry)) {
    throw new Error("Manifest tidak valid: periksa id, name, version, dan entry.");
  }
  return manifest;
}
async function migrateLegacyPackages(catalog, githubToken, blobToken) {
  const { put } = await import("@vercel/blob");
  let migrated = 0;
  for (const app of catalog.apps) {
    if (!safeId(app.id) || !safeVersion(app.version)) continue;
    if (typeof app.blobUrl === "string" && app.blobUrl.startsWith("https://")) {
      await savePackageUrl(app.id, app.version, { url: app.blobUrl, sha256: app.sha256, size: app.size });
      delete app.blobUrl;
      migrated++;
      continue;
    }
    if (typeof app.packagePath !== "string" || !app.packagePath.startsWith("NAPP/") || app.packagePath.split("/").includes("..")) continue;
    const source = await fetch(RAW_ROOT + app.packagePath.split("/").map(encodeURIComponent).join("/"));
    if (!source.ok) throw new Error(`Paket lama ${app.id} tidak bisa dibaca untuk migrasi.`);
    const bytes = Buffer.from(await source.arrayBuffer());
    const manifest = await validatePackage(bytes);
    if (manifest.id !== app.id || manifest.version !== app.version) throw new Error("Metadata paket lama tidak cocok dengan katalog.");
    const blob = await put(`napp-packages/${app.id}/${app.version}.napp`, bytes, {
      access: "public", token: blobToken, addRandomSuffix: false, allowOverwrite: true, contentType: "application/zip"
    });
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    await savePackageUrl(app.id, app.version, { url: blob.url, sha256, size: bytes.length });
    app.sha256 = sha256;
    app.size = bytes.length;
    app.packagePath = `napp-packages/${app.id}/${app.version}.napp`;
    delete app.blobUrl;
    migrated++;
  }
  return migrated;
}
export default async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return send(res, 405, { error: "Method not allowed." }); }
  if (!sameOrigin(req)) return send(res, 403, { error: "Cross-origin publishing is not allowed." });
  const githubToken = process.env.GITHUB_TOKEN, blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (!githubToken || !blobToken) return send(res, 500, { error: "Tambahkan GITHUB_TOKEN dan BLOB_READ_WRITE_TOKEN di Vercel Environment Variables." });
  try {
    if (req.body?.migrateOnly === true) {
      const legacyCatalogFile = await github("NAPP/catalog.json", githubToken);
      if (!legacyCatalogFile?.content) throw new Error("NAPP/catalog.json tidak ditemukan.");
      const legacyDecoded = Buffer.from(String(legacyCatalogFile.content).replace(/\s/g, ""), "base64").toString("utf8");
      const legacyParsed = JSON.parse(legacyDecoded);
      const legacyCatalog = { ...legacyParsed, apps: Array.isArray(legacyParsed.apps) ? legacyParsed.apps : [] };
      const migratedCount = await migrateLegacyPackages(legacyCatalog, githubToken, blobToken);
      if (migratedCount) {
        legacyCatalog.updatedAt = new Date().toISOString();
        await writeCatalog(legacyCatalogFile, legacyCatalog, githubToken);
      }
      return send(res, 200, { ok: true, migratedPackageUrls: migratedCount });
    }
    const developer = await verifiedDeveloper(req);
    const blobUrl = req.body?.blobUrl;
    if (typeof blobUrl !== "string") return send(res, 400, { error: "Public Blob URL tidak valid." });
    const parsedUrl = new URL(blobUrl);
    if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.endsWith(".public.blob.vercel-storage.com")) return send(res, 400, { error: "Paket harus berasal dari Public Vercel Blob NexOS." });
    const response = await fetch(parsedUrl);
    if (!response.ok) throw new Error("Paket Blob tidak dapat dibaca.");
    const bytes = Buffer.from(await response.arrayBuffer());
    const manifest = await validatePackage(bytes);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const file = await github("NAPP/catalog.json", githubToken);
    if (!file?.content) throw new Error("NAPP/catalog.json tidak ditemukan.");
    const decoded = Buffer.from(String(file.content).replace(/\s/g, ""), "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    const catalog = { ...parsed, apps: Array.isArray(parsed.apps) ? parsed.apps : [] };
    const db = rtdb();
    const ownerRef = db.ref("nappOwners/" + rtdbKey(manifest.id));
    const ownerSnapshot = await ownerRef.get();
    if (ownerSnapshot.exists() && ownerSnapshot.val()?.uid !== developer.uid) throw new Error("App ID ini sudah dimiliki developer lain.");
    if (!ownerSnapshot.exists() && catalog.apps.some(item => item.id === manifest.id) && developer.email?.toLowerCase() !== "kallxbussines@gmail.com") {
      throw new Error("Package lama belum memiliki data kepemilikan. Hanya akun developer utama yang dapat mengklaim package legacy.");
    }
    await ownerRef.set({ uid: developer.uid, email: developer.email, claimedAt: new Date().toISOString() });
    await db.ref("developers/" + developer.uid).update({ email: developer.email, displayName: developer.name || "NexOS Developer", updatedAt: new Date().toISOString() });
    const migrated = await migrateLegacyPackages(catalog, githubToken, blobToken);
    await savePackageUrl(manifest.id, manifest.version, { url: blobUrl, sha256: digest, size: bytes.length });
    const appData = {
      id: manifest.id, name: manifest.name.trim(), version: manifest.version,
      description: typeof manifest.description === "string" ? manifest.description.slice(0, 280) : "",
      developer: typeof manifest.developer === "string" ? manifest.developer.slice(0, 80) : "Independent developer",
      packagePath: `napp-packages/${manifest.id}/${manifest.version}.napp`, sha256: digest, size: bytes.length,
      offlineSupport: manifest.offlineSupport === true,
      networkRequired: manifest.networkAccess === "required" || manifest.networkRequired === true,
      networkAccess: manifest.networkAccess || (manifest.networkRequired ? "required" : "none"),
      permissions: Array.isArray(manifest.permissions) ? manifest.permissions : [], publishedAt: new Date().toISOString()
    };
    catalog.apps = catalog.apps.filter(item => item.id !== appData.id);
    catalog.apps.unshift(appData);
    catalog.updatedAt = new Date().toISOString();
    await writeCatalog(file, catalog, githubToken);
    return send(res, 200, { ok: true, message: `${appData.name} v${appData.version} berhasil dipublikasikan ke Global NAPP.`, migratedPackageUrls: migrated });
  } catch (error) {
    console.error("NAPP Firebase RTDB publish failed:", error);
    return send(res, 400, { error: error instanceof Error ? error.message : "Publish ke Global NAPP gagal." });
  }
}
