import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CloudDownload, FileArchive, Globe2, HardDriveDownload, PackageCheck, Search, UploadCloud } from "lucide-react";
import { installNapp } from "./napp/installer";
import { inspectNappArchive } from "./napp/archive";

type CatalogApp = {
  id: string; name: string; version: string; description?: string; developer?: string;
  packagePath: string; sha256?: string; size?: number; offlineSupport?: boolean;
  networkRequired?: boolean; networkAccess?: "none" | "optional" | "required"; permissions?: string[]; publishedAt?: string;
};
type Props = { onBack: () => void; onNotice: (kind: "success" | "error", message: string) => void; onInstalled: () => void; };
const OWNER = "kallxbussines23";
const REPOSITORY = "OperasiSystem";
const BRANCH = "main";
const CATALOG_URL = `https://raw.githubusercontent.com/${OWNER}/${REPOSITORY}/${BRANCH}/NAPP/catalog.json`;
const RAW_BASE = `https://raw.githubusercontent.com/${OWNER}/${REPOSITORY}/${BRANCH}/`;
const API_BASE = `https://api.github.com/repos/${OWNER}/${REPOSITORY}/contents/`;

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function githubRequest(path: string, token: string, init: RequestInit = {}) {
  const response = await fetch(API_BASE + path.split("/").map(encodeURIComponent).join("/"), {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.message || `GitHub API returned ${response.status}.`;
    if (response.status === 401 || response.status === 403) throw new Error("Token ditolak. Periksa token dan izin Contents: Read and write.");
    if (response.status === 404) return null;
    throw new Error(message);
  }
  return payload;
}

async function commitGithubFile(path: string, content: string, token: string, message: string) {
  const existing = await githubRequest(path, token);
  return githubRequest(path, token, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      content,
      branch: BRANCH,
      ...(existing?.sha ? { sha: existing.sha } : {})
    })
  });
}

export default function GlobalNappStore({ onBack, onNotice, onInstalled }: Props) {
  const [apps, setApps] = useState<CatalogApp[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [showPublisher, setShowPublisher] = useState(false);
  const [packageFile, setPackageFile] = useState<File | null>(null);
  const [githubToken, setGithubToken] = useState("");
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function loadCatalog() {
    setLoading(true);
    try {
      const response = await fetch(CATALOG_URL, { cache: "no-store" });
      if (!response.ok) throw new Error("Katalog Global NAPP tidak dapat dimuat.");
      const data = await response.json();
      setApps(Array.isArray(data.apps) ? data.apps : []);
    } catch (error) {
      onNotice("error", error instanceof Error ? error.message : "Gagal memuat katalog.");
    } finally { setLoading(false); }
  }
  useEffect(() => { void loadCatalog(); }, []);

  const filtered = apps.filter((app) => {
    const term = query.trim().toLowerCase();
    return !term || [app.name, app.id, app.description || "", app.developer || ""].some((value) => value.toLowerCase().includes(term));
  });

  async function install(app: CatalogApp) {
    setBusyId(app.id);
    try {
      const response = await fetch(RAW_BASE + app.packagePath);
      if (!response.ok) throw new Error("Paket aplikasi tidak ditemukan di repository.");
      const blob = await response.blob();
      if (app.sha256) {
        const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
        const actual = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
        if (actual !== app.sha256) throw new Error("Checksum paket tidak cocok. Instalasi dibatalkan.");
      }
      const installed = await installNapp(blob);
      onInstalled();
      onNotice("success", installed.name + " berhasil di-install dari Global NAPP.");
    } catch (error) {
      onNotice("error", error instanceof Error ? error.message : "Instalasi gagal.");
    } finally { setBusyId(""); }
  }

  async function publish() {
    if (!packageFile || !githubToken.trim()) {
      onNotice("error", "Pilih file .napp dan masukkan GitHub Fine-grained Token.");
      return;
    }
    if (!packageFile.name.toLowerCase().endsWith(".napp")) {
      onNotice("error", "File harus berekstensi .napp.");
      return;
    }
    if (packageFile.size > 50 * 1024 * 1024) {
      onNotice("error", "Ukuran paket maksimal 50 MB.");
      return;
    }
    setPublishing(true);
    try {
      const validated = await inspectNappArchive(packageFile);
      const manifest = validated.manifest;
      const bytes = new Uint8Array(await packageFile.arrayBuffer());
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sha256 = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
      const packagePath = `NAPP/${manifest.id}/${manifest.version}.napp`;
      const packageBase64 = encodeBase64(bytes);
      await commitGithubFile(packagePath, packageBase64, githubToken.trim(), `Publish NAPP ${manifest.id} v${manifest.version}`);

      const currentCatalog = await githubRequest("NAPP/catalog.json", githubToken.trim());
      let catalog: { schemaVersion: number; updatedAt?: string | null; apps: CatalogApp[] } = { schemaVersion: 1, apps: [] };
      if (currentCatalog?.content) {
        const decoded = atob(String(currentCatalog.content).replace(/\s/g, ""));
        const parsed = JSON.parse(decodeURIComponent(Array.from(decoded, (char) => "%" + char.charCodeAt(0).toString(16).padStart(2, "0")).join("")));
        catalog = { schemaVersion: 1, apps: [], ...parsed };
      }
      const entry: CatalogApp = {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description || "",
        developer: manifest.developer || "Independent developer",
        packagePath,
        sha256,
        size: packageFile.size,
        offlineSupport: manifest.offlineSupport === true,
        networkRequired: manifest.networkAccess === "required" || manifest.networkRequired === true,
        networkAccess: manifest.networkAccess || (manifest.networkRequired ? "required" : "none"),
        permissions: manifest.permissions,
        publishedAt: new Date().toISOString()
      };
      catalog.apps = (catalog.apps || []).filter((item) => !(item.id === entry.id && item.version === entry.version));
      catalog.apps.unshift(entry);
      catalog.updatedAt = new Date().toISOString();
      const catalogText = JSON.stringify(catalog, null, 2) + "\n";
      const catalogBytes = new TextEncoder().encode(catalogText);
      await githubRequest("NAPP/catalog.json", githubToken.trim(), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: `Update Global NAPP catalog: ${manifest.id}`,
          content: encodeBase64(catalogBytes),
          branch: BRANCH,
          ...(currentCatalog?.sha ? { sha: currentCatalog.sha } : {})
        })
      });
      onNotice("success", manifest.name + " v" + manifest.version + " berhasil dipublikasikan ke GitHub.");
      setPackageFile(null);
      setGithubToken("");
      if (fileRef.current) fileRef.current.value = "";
      setShowPublisher(false);
      await loadCatalog();
    } catch (error) {
      onNotice("error", error instanceof Error ? error.message : "Upload gagal.");
    } finally { setPublishing(false); }
  }

  return <section className="global-store">
    <div className="store-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17} /> HOME</button><span className="builder-code">NEXOS NETWORK / GLOBAL NAPP</span></div>
    <div className="store-hero"><div><p className="eyebrow"><Globe2 size={13} /> GLOBAL APPLICATION NETWORK</p><h1>GLOBAL <em>NAPP.</em></h1><p>Discover, install, and manage applications published for NexOS.</p></div><div className="store-total"><strong>{String(apps.length).padStart(2,"0")}</strong><span>PACKAGES<br/>PUBLISHED</span></div></div>
    <div className="store-controls"><label className="search-box"><Search size={17}/><input aria-label="Search Global NAPP" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="SEARCH GLOBAL APPS"/></label><button className="build-button" onClick={() => setShowPublisher((value) => !value)}><UploadCloud size={16}/>{showPublisher ? "CLOSE PUBLISHER" : "DEVELOPER PUBLISH"}</button></div>
    {showPublisher && <div className="publisher-panel">
      <div><span className="section-kicker">DEVELOPER CHANNEL / GITHUB DIRECT</span><h2>PUBLISH <b>PACKAGE</b></h2><p>Package and catalog are committed directly to the NexOS GitHub repository. Your token is held only in this page's memory and is cleared after publishing or leaving this store.</p></div>
      <input ref={fileRef} className="store-file-input" type="file" accept=".napp,application/zip" onChange={(event) => setPackageFile(event.target.files?.[0] || null)}/>
      <button className="outline-button" onClick={() => fileRef.current?.click()}><FileArchive size={15}/>{packageFile ? packageFile.name : "SELECT .NAPP FILE"}</button>
      <label className="publisher-key"><span>GITHUB FINE-GRAINED TOKEN · CONTENTS READ/WRITE</span><input type="password" autoComplete="off" spellCheck={false} value={githubToken} onChange={(event) => setGithubToken(event.target.value)} placeholder="github_pat_..."/></label>
      <button className="install-button" onClick={() => void publish()} disabled={publishing}><UploadCloud size={16}/>{publishing ? "PUBLISHING TO GITHUB..." : "PUBLISH TO GLOBAL NAPP"}</button>
      <p className="publisher-security">TOKEN SECURITY: Use a fine-grained token restricted to this repository with Contents read/write. Never use a classic token with broad account access.</p>
    </div>}
    <div className="store-section-title"><div><span className="section-kicker">PUBLIC CATALOG / 001</span><h2>DISCOVER <b>APPS</b></h2></div><span className="app-count">{apps.length} LISTED</span></div>
    {loading ? <div className="store-empty">LOADING GLOBAL CATALOG...</div> : filtered.length === 0 ? <div className="store-empty">{apps.length ? "NO APPS MATCH YOUR SEARCH." : "NO PACKAGES PUBLISHED YET."}</div> : <div className="store-grid">{filtered.map((app) => <article className="store-card" key={app.id}>
      <div className="store-card-head"><span className="store-app-icon"><PackageCheck size={22}/></span><span className="store-version">v{app.version}</span></div>
      <h3>{app.name}</h3><p className="store-app-id">{app.id}</p><p className="store-description">{app.description || "A NexOS application package."}</p>
      <div className="store-meta"><span>BY {app.developer || "INDEPENDENT DEV"}</span><span className={app.offlineSupport ? "offline-tag" : "online-tag"}>{app.networkAccess === "required" || app.networkRequired ? "NETWORK REQUIRED" : app.networkAccess === "optional" ? "HYBRID / OPTIONAL NET" : app.offlineSupport ? "OFFLINE READY" : "OFFLINE NOT VERIFIED"}</span></div>
      <button className="store-install" onClick={() => void install(app)} disabled={busyId === app.id}><HardDriveDownload size={16}/>{busyId === app.id ? "INSTALLING..." : "INSTALL APP"}</button>
    </article>)}</div>}
    <div className="store-foot"><CloudDownload size={14}/> INSTALLED PACKAGES ARE STORED LOCALLY. OFFLINE OPERATION DEPENDS ON EACH APP'S IMPLEMENTATION.</div>
  </section>;
}
