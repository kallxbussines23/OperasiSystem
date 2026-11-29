import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, AppWindow, FileArchive, Folder, Info, Play, Plus, Search, Settings2, Trash2, X, Hammer, Globe2 } from "lucide-react";
import { installNapp } from "./napp/installer";
import { buildRuntimeDocument } from "./napp/runtime";
import { appStore } from "./storage/appStore";
import NappBuilder from "./NappBuilder";
import GlobalNappStore from "./GlobalNappStore";
import DeveloperDashboard from "./DeveloperDashboard";
import FileManager from "./FileManager";
import NotificationCenter, { sendSystemNotification } from "./NotificationCenter";
import type { InstalledNapp } from "./napp/types";
import "./styles.css";

type Notice = { kind: "success" | "error"; message: string };

export default function App() {
  const [apps, setApps] = useState<InstalledNapp[]>([]);
  const [selected, setSelected] = useState<InstalledNapp | null>(null);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeApp, setActiveApp] = useState<InstalledNapp | null>(null);
  const [activeHtml, setActiveHtml] = useState("");
  const [showManager, setShowManager] = useState(false);
  const [activeTab, setActiveTab] = useState<"build" | "store" | "installed" | "developer">("installed");
  const [showFileManager, setShowFileManager] = useState(false);
  const [queuedGlobalPackage, setQueuedGlobalPackage] = useState<File | null>(null);
  const [iconUrls, setIconUrls] = useState<Record<string, string>>({});
  const runtimeUrls = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  async function refreshApps() {
    try { const installed = await appStore.list(); setApps(installed); setSelected((current) => current ? installed.find((app) => app.id === current.id) ?? null : null); }
    catch (error) { setNotice({ kind: "error", message: error instanceof Error ? error.message : "Penyimpanan belum tersedia." }); }
  }
  useEffect(() => { void refreshApps(); }, []);
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const app of apps) if (app.icon) next[app.id] = URL.createObjectURL(app.icon);
    setIconUrls(next);
    return () => Object.values(next).forEach(URL.revokeObjectURL);
  }, [apps]);
  useEffect(() => () => runtimeUrls.current.forEach(URL.revokeObjectURL), []);

  useEffect(() => {
    const onBridgeMessage = async (event: MessageEvent) => {
      const data = event.data;
      if (!activeApp || event.source !== document.querySelector<HTMLIFrameElement>(".app-frame")?.contentWindow ||
          !data || data.channel !== "NEXOS_NAPP" || data.appId !== activeApp.id || !Number.isInteger(data.id)) return;
      const reply = (value?: unknown, error?: string) => {
        (event.source as WindowProxy).postMessage({ channel: "NEXOS_NAPP_RESULT", appId: activeApp.id, id: data.id, value, error }, "*");
      };
      if (!activeApp.manifest.permissions.includes("storage")) { reply(undefined, "Permission storage belum diberikan."); return; }
      try {
        if (data.action === "get") reply(await appStore.getData(activeApp.id, String(data.key)));
        else if (data.action === "set") {
          const serialized = JSON.stringify(data.value);
          if (serialized.length > 100_000) throw new Error("Data melebihi batas 100 KB per nilai.");
          await appStore.setData(activeApp.id, String(data.key), data.value); reply(true);
        } else if (data.action === "remove") { await appStore.removeData(activeApp.id, String(data.key)); reply(true); }
        else reply(undefined, "Aksi bridge tidak dikenal.");
      } catch (error) { reply(undefined, error instanceof Error ? error.message : "Storage gagal."); }
    };
    window.addEventListener("message", onBridgeMessage);
    return () => window.removeEventListener("message", onBridgeMessage);
  }, [activeApp]);

  const filteredApps = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return apps.filter((app) => !normalized || app.name.toLowerCase().includes(normalized) || app.id.includes(normalized));
  }, [apps, query]);

  async function handleInstall(file?: File) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".napp")) { setNotice({ kind: "error", message: "Pilih file dengan ekstensi .napp." }); return; }
    setBusy(true); setNotice(null);
    try {
      const installed = await installNapp(file);
      await refreshApps();
      setSelected(installed);
      setNotice({ kind: "success", message: `${installed.name} berhasil dipasang.` });
      sendSystemNotification("Aplikasi berhasil dipasang", `${installed.name} sudah tersedia di Installed Apps.`, "success");
    } catch (error) { const message = error instanceof Error ? error.message : "Paket tidak dapat dipasang."; setNotice({ kind: "error", message }); sendSystemNotification("Instalasi gagal", message, "error"); }
    finally { setBusy(false); if (fileInput.current) fileInput.current.value = ""; }
  }

  async function launchApp(app: InstalledNapp) {
    try {
      const document = await buildRuntimeDocument(app);
      runtimeUrls.current.forEach(URL.revokeObjectURL);
      runtimeUrls.current = document.assetUrls;
      setActiveHtml(document.html);
      setActiveApp(app);
      setShowManager(false);
      setNotice(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal menyiapkan runtime aplikasi.";
      setNotice({ kind: "error", message });
      sendSystemNotification("Aplikasi tidak dapat dibuka", message, "error");
    }
  }

  async function handleUninstall(app: InstalledNapp) {
    if (!window.confirm(`Hapus ${app.name} dari NexOS?`)) return;
    try {
      await appStore.uninstall(app.id);
      if (activeApp?.id === app.id) { setActiveApp(null); setActiveHtml(""); runtimeUrls.current.forEach(URL.revokeObjectURL); runtimeUrls.current = []; }
      await refreshApps();
      setNotice({ kind: "success", message: `${app.name} dihapus.` });
      sendSystemNotification("Aplikasi dihapus", `${app.name} telah dihapus dari NexOS.`, "info");
    } catch (error) { setNotice({ kind: "error", message: error instanceof Error ? error.message : "Gagal menghapus aplikasi." }); }
  }

  return (
    <main className="nexos-shell">
      <header className="topbar">
        <a className="wordmark" href="#home" aria-label="NexOS home"><span>NEX</span><b>OS</b><i>CORE 01</i></a>
        <div className="topbar-status"><span className="status-dot" /> LOCAL RUNTIME <span className="status-divider" /> NAPP / 1.0</div>
        <div className="topbar-actions"><NotificationCenter /><button className="icon-button manager-toggle" onClick={() => setShowManager((value) => !value)} aria-label="Buka pengelola aplikasi"><Settings2 size={19} /></button></div>
      </header>
      {notice && !activeApp && <div className={`global-notice notice notice-${notice.kind}`} role="status"><span>{notice.kind === "success" ? "✓" : "!"}</span>{notice.message}<button onClick={() => setNotice(null)} aria-label="Tutup notifikasi"><X size={15} /></button></div>}
      {!activeApp && !showFileManager && <nav className="workspace-tabs" aria-label="NexOS workspace tabs">
        <button className={activeTab === "build" ? "workspace-tab active" : "workspace-tab"} onClick={() => { setActiveTab("build"); setShowManager(false); setNotice(null); }}><Hammer size={16} /><span>NAPP BUILD</span><small>01</small></button>
        <button className={activeTab === "store" ? "workspace-tab active" : "workspace-tab"} onClick={() => { setActiveTab("store"); setShowManager(false); setNotice(null); }}><Globe2 size={16} /><span>GLOBAL STORE</span><small>02</small></button>
        <button className={activeTab === "installed" ? "workspace-tab active" : "workspace-tab"} onClick={() => { setActiveTab("installed"); setNotice(null); }}><AppWindow size={16} /><span>INSTALLED APPS</span><small>03</small></button>
        <button className={activeTab === "developer" ? "workspace-tab active" : "workspace-tab"} onClick={() => { setActiveTab("developer"); setShowManager(false); setNotice(null); }}><Settings2 size={16} /><span>DEV DASHBOARD</span><small>04</small></button>
      </nav>}
      {activeApp ? (
        <section className="runtime-view" aria-label={`Aplikasi ${activeApp.name}`}>
          <div className="runtime-toolbar">
            <button className="back-button" onClick={() => { setActiveApp(null); setActiveHtml(""); runtimeUrls.current.forEach(URL.revokeObjectURL); runtimeUrls.current = []; }}><ArrowLeft size={18} /> HOME</button>
            <span className="runtime-title">{activeApp.name}</span><span className="runtime-version">v{activeApp.version}</span>
          </div>
          <iframe className="app-frame" title={activeApp.name} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={activeHtml} />
        </section>
      ) : showFileManager ? (
        <FileManager onBack={() => setShowFileManager(false)} onPackageReady={(file) => { setQueuedGlobalPackage(file); setShowFileManager(false); setActiveTab("store"); setNotice({ kind: "success", message: "Paket selesai disiapkan. Mengirim ke Global NAPP Store..." }); }} />
      ) : activeTab === "store" ? (
        <GlobalNappStore onBack={() => { setActiveTab("installed"); setNotice(null); }} onNotice={(kind, message) => { setNotice({ kind, message }); sendSystemNotification("Global Store", message, kind); }} onInstalled={() => void refreshApps()} initialPackageFile={queuedGlobalPackage} autoPublishInitialPackage onPackageConsumed={() => setQueuedGlobalPackage(null)} />
      ) : activeTab === "developer" ? (
        <DeveloperDashboard onBack={() => { setActiveTab("installed"); setNotice(null); }} onNotice={(kind, message) => { setNotice({ kind, message }); sendSystemNotification("Developer Dashboard", message, kind); }} />
      ) : activeTab === "build" ? (
        <NappBuilder onBack={() => { setActiveTab("installed"); setNotice(null); }} onNotice={(kind, message) => setNotice({ kind, message })} />
      ) : (
        <section className="home-view" id="home">
          <div className="hero-line"><div><p className="eyebrow"><span className="eyebrow-mark">✳</span> BROWSER OPERATING ENVIRONMENT</p><h1>YOUR SPACE.<br /><em>YOUR APPS.</em></h1></div><div className="hero-index"><strong>01</strong><span>HOME<br />SCREEN</span></div></div>
          <div className="control-strip">
            <div className="search-box"><Search size={17} /><input aria-label="Cari aplikasi" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="SEARCH INSTALLED APPS" /></div>
<button className="install-button" onClick={() => fileInput.current?.click()} disabled={busy}><Plus size={18} /><span>{busy ? "INSTALLING..." : "INSTALL NAPP"}</span></button>
            <input ref={fileInput} className="file-input" type="file" accept=".napp,application/zip" onChange={(event) => void handleInstall(event.target.files?.[0])} />
          </div>
          <div className="section-heading"><div><span className="section-kicker">APPLICATIONS / 001</span><h2>INSTALLED <b>APPS</b></h2></div><span className="app-count">{String(apps.length).padStart(2, "0")} TOTAL</span></div>
          <div className="system-app-grid"><article className="app-tile system-app-tile"><button className="app-launch" onClick={() => setShowFileManager(true)}><span className="app-icon"><Folder size={27}/></span><span className="app-name">File Manager</span><span className="app-id">nexos.system.files</span><span className="launch-hint"><Play size={12}/> OPEN SYSTEM APP</span></button><span className="tile-number">SYS</span></article></div>
          {apps.length === 0 ? (
            <div className="empty-state"><div className="empty-symbol"><FileArchive size={31} strokeWidth={1.5} /></div><div><h3>NO APPS INSTALLED</h3><p>Your home screen is clear. Build or install a <b>.napp</b> package to get started.</p></div><button className="outline-button" onClick={() => setActiveTab("build")}><Hammer size={16} /> OPEN NAPP BUILDER</button></div>
          ) : filteredApps.length === 0 ? (
            <div className="empty-state compact"><Search size={24} /><p>No apps match “{query}”.</p></div>
          ) : (
            <div className="app-grid">{filteredApps.map((app, index) => (
              <article className="app-tile" key={app.id}>
                <button className={`app-launch ${selected?.id === app.id ? "is-selected" : ""}`} onClick={() => setSelected(app)} aria-label={`Pilih ${app.name}`} aria-pressed={selected?.id === app.id}>
                  <span className="app-icon">{iconUrls[app.id] ? <img src={iconUrls[app.id]} alt="" /> : <AppWindow size={27} strokeWidth={1.6} />}</span>
                  <span className="app-name">{app.name}</span><span className="app-id">{app.id}</span><span className="launch-hint"><Info size={12} /> DETAILS</span>
                </button><span className="tile-number">{String(index + 1).padStart(2, "0")}</span>
              </article>
            ))}</div>
          )}
          {selected && (
            <section className="launcher-details" aria-label="Metadata aplikasi terpilih">
              <div className="details-heading"><div><span className="section-kicker">SELECTED APPLICATION</span><h2>APP <b>METADATA</b></h2></div><button className="details-close" onClick={() => setSelected(null)} aria-label="Tutup metadata"><X size={17} /></button></div>
              <div className="details-body"><div className="details-app-icon">{iconUrls[selected.id] ? <img src={iconUrls[selected.id]} alt="" /> : <AppWindow size={27} />}</div><div className="details-copy"><h3>{selected.name}</h3><p>{selected.description || selected.manifest.description || "No description provided."}</p></div></div>
              <dl className="details-metadata"><div><dt>APP ID</dt><dd>{selected.id}</dd></div><div><dt>VERSION</dt><dd>{selected.version}</dd></div><div><dt>DEVELOPER</dt><dd>{selected.manifest.developer || "Unknown"}</dd></div><div><dt>PACKAGE CONTENT</dt><dd>{(selected.files.reduce((sum, file) => sum + (file.size || file.blob.size || 0), 0) / 1024).toFixed(1)} KB</dd></div><div><dt>PERMISSIONS</dt><dd>{selected.manifest.permissions.length ? selected.manifest.permissions.join(", ") : "None"}</dd></div><div><dt>OFFLINE SUPPORT</dt><dd>{selected.manifest.offlineSupport ? "SUPPORTED" : "NOT DECLARED"}</dd></div><div><dt>NETWORK ACCESS</dt><dd>{(selected.manifest.networkAccess ?? (selected.manifest.networkRequired ? "required" : "optional")).toUpperCase()}</dd></div></dl>
              <button className="launch-selected" onClick={() => void launchApp(selected)}><Play size={15} fill="currentColor" /> LAUNCH APPLICATION</button>
            </section>
          )}
          <footer className="home-footer"><span>NEXOS / WEB RUNTIME</span><span>NOT ANDROID · NOT AN APK INSTALLER</span><span>BUILD 0.3.0</span></footer>
        </section>
      )}
      {showManager && !activeApp && activeTab === "installed" && (
        <aside className="manager-panel" aria-label="App manager">
          <div className="manager-header"><div><span className="section-kicker">SYSTEM TOOL / 01</span><h2>APP <b>MANAGER</b></h2></div><button className="icon-button" onClick={() => setShowManager(false)} aria-label="Tutup pengelola"><X size={19} /></button></div>
          {apps.length === 0 ? <p className="manager-empty">Belum ada aplikasi yang terpasang.</p> : apps.map((app) => (
            <div className="manager-row" key={app.id}><div><strong>{app.name}</strong><small>{app.id} · {app.version}</small></div><button className="remove-button" onClick={() => void handleUninstall(app)} aria-label={`Hapus ${app.name}`}><Trash2 size={17} /></button></div>
          ))}
          <div className="manager-foot"><Info size={14} /> Apps are stored locally in this browser.</div>
        </aside>
      )}
    </main>
  );
}
