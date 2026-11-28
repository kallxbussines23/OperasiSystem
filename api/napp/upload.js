import JSZip from "jszip";
import { createHash } from "node:crypto";

const OWNER = "kallxbussines23";
const REPO = "OperasiSystem";
const BRANCH = "main";
const MAX_BYTES = 3 * 1024 * 1024;
const API_ROOT = `https://api.github.com/repos/${OWNER}/${REPO}/contents`;

export const config = { api: { bodyParser: false } };

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("PACKAGE_TOO_LARGE");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function safeSegment(value) {
  return typeof value === "string" && /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(value);
}

async function github(path, token, options = {}) {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${API_ROOT}/${encoded}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.headers || {})
    }
  });
  if (response.status === 404) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || `GitHub API error ${response.status}`);
  return data;
}

async function putFile(path, contentBase64, token, message, existingSha) {
  return github(path, token, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      content: contentBase64,
      branch: BRANCH,
      ...(existingSha ? { sha: existingSha } : {})
    })
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Method not allowed." });
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return send(res, 403, { error: "Cross-origin publishing is not allowed." });
    } catch {
      return send(res, 403, { error: "Invalid request origin." });
    }
  }

  const token = process.env.GITHUB_TOKEN;
  if (!token) return send(res, 500, { error: "Server belum dikonfigurasi. Tambahkan GITHUB_TOKEN di Vercel Environment Variables." });
  if (!String(req.headers["content-type"] || "").includes("application/octet-stream")) {
    return send(res, 415, { error: "Gunakan upload file .napp secara langsung." });
  }

  try {
    const bytes = await readBody(req);
    if (!bytes.length) return send(res, 400, { error: "File .napp kosong." });

    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const manifestFile = zip.file("manifest.json");
    if (!manifestFile) return send(res, 400, { error: "manifest.json tidak ditemukan di root paket." });
    const manifest = JSON.parse(await manifestFile.async("string"));
    const { id, name, version, entry } = manifest || {};
    if (!safeSegment(id) || typeof name !== "string" || !name.trim() || name.length > 64 ||
        typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version) ||
        typeof entry !== "string" || !entry.startsWith("app/") || entry.split("/").some(part => !part || part === "." || part === "..") ||
        !zip.file(entry)) {
      return send(res, 400, { error: "Manifest tidak valid: periksa id, name, version, dan entry." });
    }

    const digest = createHash("sha256").update(bytes).digest("hex");
    const packagePath = `NAPP/${id}/${version}.napp`;
    const existingPackage = await github(packagePath, token);
    await putFile(packagePath, bytes.toString("base64"), token,
      `Publish NAPP ${id} v${version}`, existingPackage?.sha);

    const catalogFile = await github("NAPP/catalog.json", token);
    let catalog = { schemaVersion: 1, updatedAt: null, apps: [] };
    if (catalogFile?.content) {
      const decoded = Buffer.from(String(catalogFile.content).replace(/\s/g, ""), "base64").toString("utf8");
      const parsed = JSON.parse(decoded);
      catalog = { ...catalog, ...parsed, apps: Array.isArray(parsed.apps) ? parsed.apps : [] };
    }
    const entryData = {
      id, name: name.trim(), version,
      description: typeof manifest.description === "string" ? manifest.description.slice(0, 280) : "",
      developer: typeof manifest.developer === "string" ? manifest.developer.slice(0, 80) : "Independent developer",
      packagePath, sha256: digest, size: bytes.length,
      offlineSupport: manifest.offlineSupport === true,
      networkRequired: manifest.networkAccess === "required" || manifest.networkRequired === true,
      networkAccess: manifest.networkAccess || (manifest.networkRequired ? "required" : "none"),
      permissions: Array.isArray(manifest.permissions) ? manifest.permissions : [],
      publishedAt: new Date().toISOString()
    };
    catalog.apps = catalog.apps.filter(item => !(item.id === id && item.version === version));
    catalog.apps.unshift(entryData);
    catalog.updatedAt = new Date().toISOString();
    const catalogBytes = Buffer.from(JSON.stringify(catalog, null, 2) + "\n", "utf8");
    await putFile("NAPP/catalog.json", catalogBytes.toString("base64"), token,
      `Update Global NAPP catalog: ${id}`, catalogFile?.sha);

    return send(res, 200, {
      ok: true,
      message: `${name} v${version} berhasil dipublikasikan ke Global NAPP.`,
      packagePath
    });
  } catch (error) {
    if (error instanceof Error && error.message === "PACKAGE_TOO_LARGE") {
      return send(res, 413, { error: "Ukuran paket maksimal 3 MB untuk endpoint Vercel Functions ini." });
    }
    console.error("NAPP publish failed:", error);
    return send(res, 400, { error: error instanceof Error ? error.message : "Upload gagal diproses." });
  }
}
