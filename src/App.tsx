import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, AppWindow, Check, Download, Info, Play, Search, X } from "lucide-react";
import { installNapp } from "./napp/installer";
import { buildRuntimeDocument } from "./napp/runtime";
import { appStore } from "./storage/appStore";
import type { InstalledNapp } from "./napp/types";
import "./styles.css";

type Notice = { kind: "success" | "error"; message: string };

export default function App() {
  const [apps, setApps] = useState<InstalledNapp[]>([]);
  const [selected, setSelected] = useState<InstalledNapp | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeApp, setActiveApp] = useState<InstalledNapp | null>(null);
  const [activeHtml, setActiveHtml] = useState("");
  const [iconUrls, setIconUrls] = useState<Record<string, string>>({});
  const runtimeUrls = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  async function refreshApps() {
    try {
      const installed = await appStore.list();
      setApps(installed);
      setSelected((current) => current ? installed.find((app) => app.id === current.id) ?? null : null);
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Penyimpanan aplikasi tidak tersedia." });
    }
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

  const visibleApps = useMemo(() => [...apps].sort((a, b) => a.name.localeCompare(b.name)), [apps]);

  async function handleInstall(file?: File) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".napp")) {
      setNotice({ kind: "error", message: "Pilih paket aplikasi .napp." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const installed = await installNapp(file);
      await refreshApps();
      setSelected(installed);
      setNotice({ kind: "success", message: installed.name + " berhasil dipasang." });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Paket tidak dapat dipasang." });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function launchApp(app: InstalledNapp) {
    try {
      const runtime = await buildRuntimeDocument(app);
      runtimeUrls.current.forEach(URL.revokeObjectURL);
      runtimeUrls.current = runtime.assetUrls;
      setActiveHtml(runtime.html);
      setActiveApp(app);
      setNotice(null);
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Aplikasi gagal dijalankan." });
    }
  }

  const packageSize = selected?.files.reduce((total, file) => total + (file.size || file.blob.size || 0), 0) ?? 0;
  const formatSize = (bytes: number) => bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / (1024 * 1024)).toFixed(2) + " MB";
  const network = selected?.manifest.networkAccess ?? (selected?.manifest.networkRequired ? "required" : "optional");

  if (activeApp) {
    return (
      <main className="nexos-shell runtime-view">
        <div className="runtime-toolbar">
          <button className="back-button" onClick={() => {
            setActiveApp(null); setActiveHtml("");
            runtimeUrls.current.forEach(URL.revokeObjectURL); runtimeUrls.current = [];
          }}><ArrowLeft size={17} /> LAUNCHER</button>
          <span className="runtime-title">{activeApp.name}</span>
          <span className="runtime-version">v{activeApp.version}</span>
        </div>
        <iframe className="app-frame" title={activeApp.name} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={activeHtml} />
      </main>
    );
  }

  return (
    <main className="nexos-shell">
      <header className="launcher-header">
        <a className="wordmark" href="#launcher" aria-label="NexOS launcher"><span>NEX</span><b>OS</b></a>
        <span className="launcher-label">APP LAUNCHER</span>
      </header>

      <section className="launcher-layout" id="launcher">
        <div className="launcher-heading">
          <div>
            <p className="eyebrow">NEXOS / INSTALLED APPLICATIONS</p>
            <h1>YOUR <em>APPS.</em></h1>
          </div>
          <button className="install-button" onClick={() => fileInput.current?.click()} disabled={busy}>
            <Download size={16} /> {busy ? "INSTALLING..." : "INSTALL APP"}
          </button>
          <input ref={fileInput} className="file-input" type="file" accept=".napp,application/zip" onChange={(event) => void handleInstall(event.target.files?.[0])} />
        </div>

        {notice && <div className={`notice notice-${notice.kind}`} role="status">
          <span>{notice.kind === "success" ? <Check size={15} /> : <Info size={15} />}</span>
          {notice.message}
          <button onClick={() => setNotice(null)} aria-label="Tutup notifikasi"><X size={15} /></button>
        </div>}

        <div className="launcher-content">
          <section className="apps-section" aria-label="Aplikasi terpasang">
            <div className="section-heading"><h2>INSTALLED APPS</h2><span>{String(apps.length).padStart(2, "0")}</span></div>
            {visibleApps.length === 0 ? (
              <div className="empty-state"><AppWindow size={28} /><strong>NO APPS INSTALLED</strong><p>Pasang paket .napp untuk menampilkannya di launcher.</p></div>
            ) : (
              <div className="app-grid">{visibleApps.map((app) => (
                <button className={`app-tile ${selected?.id === app.id ? "is-selected" : ""}`} key={app.id} onClick={() => setSelected(app)} aria-pressed={selected?.id === app.id}>
                  <span className="app-icon">{iconUrls[app.id] ? <img src={iconUrls[app.id]} alt="" /> : <AppWindow size={25} />}</span>
                  <span className="app-name">{app.name}</span>
                  <span className="app-version">VERSION {app.version}</span>
                </button>
              ))}</div>
            )}
          </section>

          <aside className="app-details" aria-label="Metadata aplikasi">
            {selected ? <>
              <div className="details-top"><span>APPLICATION DETAILS</span><span className="details-index">NAPP / 01</span></div>
              <div className="details-identity">
                <div className="details-icon">{iconUrls[selected.id] ? <img src={iconUrls[selected.id]} alt="" /> : <AppWindow size={30} />}</div>
                <div><h2>{selected.name}</h2><p>{selected.manifest.developer || "Unknown developer"}</p></div>
              </div>
              <p className="app-description">{selected.description || selected.manifest.description || "No description provided."}</p>
              <dl className="metadata-list">
                <div><dt>APP ID</dt><dd>{selected.id}</dd></div>
                <div><dt>VERSION</dt><dd>{selected.version}</dd></div>
                <div><dt>PACKAGE CONTENT</dt><dd>{formatSize(packageSize)}</dd></div>
                <div><dt>PERMISSIONS</dt><dd>{selected.manifest.permissions.length ? selected.manifest.permissions.join(", ") : "None"}</dd></div>
                <div><dt>OFFLINE SUPPORT</dt><dd>{selected.manifest.offlineSupport ? "SUPPORTED" : "NOT DECLARED"}</dd></div>
                <div><dt>NETWORK ACCESS</dt><dd>{network.toUpperCase()}</dd></div>
              </dl>
              <button className="launch-button" onClick={() => void launchApp(selected)}><Play size={16} fill="currentColor" /> LAUNCH APPLICATION</button>
            </> : <div className="details-empty"><Info size={25} /><strong>SELECT AN APP</strong><p>Pilih aplikasi untuk melihat metadata dan menjalankannya.</p></div>}
          </aside>
        </div>
        <footer className="launcher-footer"><span>NEXOS</span><span>LOCAL APP LIBRARY · .NAPP RUNTIME</span></footer>
      </section>
    </main>
  );
}
