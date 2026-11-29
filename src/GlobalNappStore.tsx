import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { ArrowLeft, CloudDownload, FileArchive, Globe2, HardDriveDownload, PackageCheck, Search, UploadCloud } from "lucide-react";
import { installNapp } from "./napp/installer";
import { auth } from "./firebase";
import { inspectNappArchive } from "./napp/archive";

type CatalogApp = {
  id: string; name: string; version: string; description?: string; developer?: string;
  packagePath: string; blobUrl?: string; sha256?: string; size?: number; offlineSupport?: boolean;
  networkRequired?: boolean; networkAccess?: "none" | "optional" | "required"; permissions?: string[]; publishedAt?: string;
};
type Props = { onBack: () => void; onNotice: (kind: "success" | "error", message: string) => void; onInstalled: () => void; initialPackageFile?: File | null; autoPublishInitialPackage?: boolean; onPackageConsumed?: () => void; };
const OWNER = "kallxbussines23";
const REPOSITORY = "OperasiSystem";
const BRANCH = "main";
const CATALOG_URL = `https://raw.githubusercontent.com/${OWNER}/${REPOSITORY}/${BRANCH}/NAPP/catalog.json`;
const RTDB_BASE = "https://nexos-5ca09-default-rtdb.asia-southeast1.firebasedatabase.app";
// Keep this encoding in sync with api/napp/publish.js (Firebase forbids dots in keys).
const rtdbKey = (value: string) => value.replace(/[.#$/]/g, "_").replaceAll("[", "_").replaceAll("]", "_");

export default function GlobalNappStore({ onBack, onNotice, onInstalled, initialPackageFile, autoPublishInitialPackage, onPackageConsumed }: Props) {
  const [apps, setApps] = useState<CatalogApp[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [showPublisher, setShowPublisher] = useState(false);
  const [packageFile, setPackageFile] = useState<File | null>(null);
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function loadCatalog() {
    setLoading(true);
    try {
      if (!initialPackageFile) {
        const migrationResponse = await fetch("/api/napp/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ migrateOnly: true }) });
        const migrationResult = await migrationResponse.json().catch(() => ({}));
        if (!migrationResponse.ok) throw new Error(migrationResult.error || "Migrasi package lama ke Vercel Blob gagal.");
      }
      const response = await fetch(CATALOG_URL, { cache: "no-store" });
      if (!response.ok) throw new Error("Katalog Global NAPP tidak dapat dimuat.");
      const data = await response.json();
      const catalogApps: CatalogApp[] = Array.isArray(data.apps) ? data.apps : [];
      const compareVersions = (a: string, b: string) => {
        const pa = a.split(/[.+-]/).slice(0, 3).map(Number);
        const pb = b.split(/[.+-]/).slice(0, 3).map(Number);
        for (let i = 0; i < 3; i++) { const delta = (pa[i] || 0) - (pb[i] || 0); if (delta) return delta; }
        return a.localeCompare(b);
      };
      const latestById = new Map<string, CatalogApp>();
      for (const app of catalogApps) { const current = latestById.get(app.id); if (!current || compareVersions(app.version, current.version) > 0) latestById.set(app.id, app); }
      setApps(Array.from(latestById.values()).sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      onNotice("error", error instanceof Error ? error.message : "Gagal memuat katalog.");
    } finally { setLoading(false); }
  }
  useEffect(() => { void loadCatalog(); }, []);
  useEffect(() => {
    if (!initialPackageFile) return;
    setPackageFile(initialPackageFile);
    setShowPublisher(true);
  }, [initialPackageFile]);
  const autoPublishStarted = useRef<File | null>(null);
  useEffect(() => {
    if (!autoPublishInitialPackage || !initialPackageFile || packageFile !== initialPackageFile) return;
    if (autoPublishStarted.current === initialPackageFile) return;
    autoPublishStarted.current = initialPackageFile;
    void publish();
  }, [autoPublishInitialPackage, initialPackageFile, packageFile]);

  const filtered = apps.filter((app) => {
    const term = query.trim().toLowerCase();
    return !term || [app.name, app.id, app.description || "", app.developer || ""].some((value) => value.toLowerCase().includes(term));
  });

  async function install(app: CatalogApp) {
    setBusyId(app.id);
    try {
      const migrationResponse = await fetch("/api/napp/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ migrateOnly: true }) });
      const migrationResult = await migrationResponse.json().catch(() => ({}));
      if (!migrationResponse.ok) throw new Error(migrationResult.error || "Migrasi package ke Blob gagal.");
      const urlPath = RTDB_BASE + "/nappPackages/" + encodeURIComponent(rtdbKey(app.id)) + "/" + encodeURIComponent(rtdbKey(app.version)) + ".json";
      const urlResponse = await fetch(urlPath, { cache: "no-store" });
      if (!urlResponse.ok) throw new Error("Firebase RTDB gagal membaca URL package (HTTP " + urlResponse.status + ").");
      const packageRecord = await urlResponse.json();
      const packageUrl = typeof packageRecord?.url === "string" ? packageRecord.url : "";
      if (!packageUrl || !packageUrl.includes(".public.blob.vercel-storage.com/")) throw new Error("URL Vercel Blob belum terdaftar untuk versi ini. Package tidak akan diambil dari GitHub.");
      const response = await fetch(packageUrl);
      if (!response.ok) throw new Error("File di Vercel Blob gagal diunduh (HTTP " + response.status + ").");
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
    if (!packageFile) { onNotice("error", "Pilih file .napp terlebih dahulu."); return; }
    if (!packageFile.name.toLowerCase().endsWith(".napp")) { onNotice("error", "File harus berekstensi .napp."); return; }
    if (packageFile.size > 50 * 1024 * 1024) { onNotice("error", "Ukuran paket maksimal 50 MB."); return; }
    setPublishing(true);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) throw new Error("Login ke Developer Dashboard dan verifikasi email sebelum publish.");
      const authToken = await currentUser.getIdToken(true);
      await inspectNappArchive(packageFile);
      const blob = await upload("napp-uploads/" + packageFile.name.replace(/[^a-zA-Z0-9._-]/g, "-"), packageFile, {
        access: "public",
        handleUploadUrl: "/api/napp/upload",
        multipart: packageFile.size > 5 * 1024 * 1024,
        clientPayload: authToken
      });
      const response = await fetch("/api/napp/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + authToken },
        body: JSON.stringify({ blobUrl: blob.url })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Publish ke Global NAPP gagal.");
      onNotice("success", result.message || "Paket berhasil dipublikasikan ke Global NAPP.");
      setPackageFile(null);
      if (fileRef.current) fileRef.current.value = "";
      setShowPublisher(false);
      onPackageConsumed?.();
      await loadCatalog();
    } catch (error) { onNotice("error", error instanceof Error ? error.message : "Upload gagal."); }
    finally { setPublishing(false); }
  }

  return <section className="global-store">
    <div className="store-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17} /> HOME</button><span className="builder-code">NEXOS NETWORK / GLOBAL NAPP</span></div>
    <div className="store-hero"><div><p className="eyebrow"><Globe2 size={13} /> GLOBAL APPLICATION NETWORK</p><h1>GLOBAL <em>NAPP.</em></h1><p>Discover, install, and manage applications published for NexOS.</p></div><div className="store-total"><strong>{String(apps.length).padStart(2,"0")}</strong><span>PACKAGES<br/>PUBLISHED</span></div></div>
    <div className="store-controls"><label className="search-box"><Search size={17}/><input aria-label="Search Global NAPP" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="SEARCH GLOBAL APPS"/></label><button className="build-button" onClick={() => setShowPublisher((value) => !value)}><UploadCloud size={16}/>{showPublisher ? "CLOSE PUBLISHER" : "DEVELOPER PUBLISH"}</button></div>
    {showPublisher && <div className="publisher-panel">
      <div><span className="section-kicker">DEVELOPER CHANNEL / SECURE PUBLISH</span><h2>PUBLISH <b>PACKAGE</b></h2><p>Upload your .napp package. NexOS validates it and publishes the package plus catalog to the official repository.</p></div>
      <input ref={fileRef} className="store-file-input" type="file" accept=".napp,application/zip" onChange={(event) => setPackageFile(event.target.files?.[0] || null)}/>
      <button className="outline-button" onClick={() => fileRef.current?.click()}><FileArchive size={15}/>{packageFile ? packageFile.name : "SELECT .NAPP FILE"}</button>
      <button className="install-button" onClick={() => void publish()} disabled={publishing}><UploadCloud size={16}/>{publishing ? "UPLOADING PACKAGE..." : "PUBLISH TO GLOBAL NAPP"}</button>
      <p className="publisher-security">Uploads are validated by the NexOS server. Maximum package size: 50 MB. Uploads go directly to public Vercel Blob.</p>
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
