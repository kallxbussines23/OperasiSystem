import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, File as FileIcon, FileImage, FileText, Folder, FolderPlus, HardDrive, Search, Trash2, Upload, RefreshCw } from "lucide-react";
import { buildNappPackage, readNappProjectZip } from "./napp/builder";
import { inspectNappArchive } from "./napp/archive";

type StoredFile = { id: string; name: string; type: string; size: number; modified: number; blob: Blob };
type FsFileHandle = { kind: "file"; name: string; getFile(): Promise<File> };
type FsDirectoryHandle = {
  kind: "directory"; name: string;
  entries(): AsyncIterableIterator<[string, FsHandle]>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsDirectoryHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
};
type FsHandle = FsFileHandle | FsDirectoryHandle;
type PickerWindow = Window & { showDirectoryPicker?: (options?: { mode?: "read" | "readwrite" }) => Promise<FsDirectoryHandle> };
type FsEntry = { name: string; handle: FsHandle };
const DB = "nexos-file-manager";
const STORE = "files";
const HANDLE_DB = "nexos-fs-access";
const HANDLE_STORE = "handles";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(HANDLE_STORE)) req.result.createObjectStore(HANDLE_STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function allFiles(): Promise<StoredFile[]> {
  const db = await openDb();
  try { return await new Promise((resolve, reject) => { const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll(); req.onsuccess = () => resolve(req.result as StoredFile[]); req.onerror = () => reject(req.error); }); } finally { db.close(); }
}
async function saveFile(file: File): Promise<void> {
  const db = await openDb();
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).put({ id: crypto.randomUUID(), name: file.name, type: file.type, size: file.size, modified: Date.now(), blob: file } satisfies StoredFile); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }); } finally { db.close(); }
}
async function removeStoredFile(id: string): Promise<void> {
  const db = await openDb();
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).delete(id); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }); } finally { db.close(); }
}
async function persistRoot(handle: FsDirectoryHandle | null): Promise<void> {
  const db = await openHandleDb();
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(HANDLE_STORE, "readwrite"); if (handle) tx.objectStore(HANDLE_STORE).put({ id: "root", handle }); else tx.objectStore(HANDLE_STORE).delete("root"); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }); } finally { db.close(); }
}
async function loadRoot(): Promise<FsDirectoryHandle | null> {
  const db = await openHandleDb();
  try { return await new Promise((resolve, reject) => { const req = db.transaction(HANDLE_STORE, "readonly").objectStore(HANDLE_STORE).get("root"); req.onsuccess = () => resolve((req.result?.handle as FsDirectoryHandle | undefined) ?? null); req.onerror = () => reject(req.error); }); } finally { db.close(); }
}
function formatSize(size: number): string { return size < 1024 ? size + " B" : size < 1048576 ? (size / 1024).toFixed(1) + " KB" : (size / 1048576).toFixed(1) + " MB"; }
function FileGlyph({ type }: { type: string }) { return type.startsWith("image/") ? <FileImage size={21}/> : type.startsWith("text/") || type.includes("pdf") ? <FileText size={21}/> : <FileIcon size={21}/>; }

export default function FileManager({ onBack, onPackageReady }: { onBack: () => void; onPackageReady: (file: File) => void }) {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [root, setRoot] = useState<FsDirectoryHandle | null>(null);
  const [current, setCurrent] = useState<FsDirectoryHandle | null>(null);
  const [path, setPath] = useState<FsDirectoryHandle[]>([]);
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [supported, setSupported] = useState(false);
  const [permissionNeeded, setPermissionNeeded] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function refreshStored() {
    try { setFiles(await allFiles()); } catch { setError("Browser storage is unavailable."); }
  }
  async function readDirectory(handle: FsDirectoryHandle) {
    setBusy(true);
    try {
      const result: FsEntry[] = [];
      for await (const [name, entry] of handle.entries()) result.push({ name, handle: entry });
      result.sort((a, b) => a.handle.kind === b.handle.kind ? a.name.localeCompare(b.name) : a.handle.kind === "directory" ? -1 : 1);
      setEntries(result);
      setCurrent(handle);
      setError("");
    } catch { setError("Folder access expired. Reconnect the storage folder to continue."); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    setSupported(typeof (window as PickerWindow).showDirectoryPicker === "function");
    void refreshStored();
    void (async () => {
      try {
        const saved = await loadRoot();
        if (!saved) return;
        // Restore the saved handle without opening the folder picker again.
        setRoot(saved);
        setPath([]);
        const permission = await saved.queryPermission({ mode: "readwrite" });
        if (permission === "granted") {
          setPermissionNeeded(false);
          await readDirectory(saved);
        } else {
          // Permission may return to "prompt" after a reload. Request it on user action.
          setPermissionNeeded(true);
          setEntries([]);
        }
      } catch { setPermissionNeeded(true); setError("Saved folder handle could not be restored. You may need to reconnect it."); }
    })();
  }, []);

  const visible = useMemo(() => entries.filter(entry => entry.name.toLowerCase().includes(query.toLowerCase())), [entries, query]);
  const visibleStored = useMemo(() => files.filter(file => file.name.toLowerCase().includes(query.toLowerCase())), [files, query]);

  async function connectFolder() {
    const choose = (window as PickerWindow).showDirectoryPicker;
    if (!choose) { setError("Direct folder access is not supported in this browser. Use Import Files below."); return; }
    setBusy(true);
    try {
      const handle = await choose.call(window, { mode: "readwrite" });
      const permission = await handle.requestPermission({ mode: "readwrite" });
      if (permission !== "granted") throw new Error("Folder permission was not granted.");
      await persistRoot(handle);
      setRoot(handle); setPath([]);
      setPermissionNeeded(false);
      await readDirectory(handle);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Could not open the selected folder.");
    } finally { setBusy(false); }
  }
  async function restoreFolderAccess() {
    if (!root) return;
    setBusy(true);
    try {
      const permission = await root.requestPermission({ mode: "readwrite" });
      if (permission !== "granted") throw new Error("Folder permission was not granted. You can retry or choose another folder.");
      setPermissionNeeded(false);
      setPath([]);
      await readDirectory(root);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore access to the saved folder.");
    } finally { setBusy(false); }
  }

  async function navigate(handle: FsDirectoryHandle) {
    if (current) setPath(previous => [...previous, current]);
    await readDirectory(handle);
  }
  async function goUp() {
    const parent = path[path.length - 1];
    if (!parent) return;
    setPath(previous => previous.slice(0, -1));
    await readDirectory(parent);
  }
  async function downloadHandle(handle: FsFileHandle) {
    try {
      const file = await handle.getFile();
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.name; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError("Could not read this file."); }
  }
  async function deleteEntry(entry: FsEntry) {
    if (!current || !window.confirm("Permanently delete " + entry.name + " from the selected folder?")) return;
    setBusy(true);
    try { await current.removeEntry(entry.name, { recursive: entry.handle.kind === "directory" }); await readDirectory(current); }
    catch { setError("Could not delete this item. Check folder permission."); }
    finally { setBusy(false); }
  }
  async function createFolder() {
    if (!current) return;
    const name = window.prompt("New folder name");
    if (!name?.trim()) return;
    setBusy(true);
    try { await current.getDirectoryHandle(name.trim(), { create: true }); await readDirectory(current); }
    catch { setError("Could not create the folder. Check the folder name and permission."); }
    finally { setBusy(false); }
  }
  async function sendPackageToGlobalStore(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError("");
    try {
      let packageFile: File;
      if (file.name.toLowerCase().endsWith(".zip")) {
        const project = await readNappProjectZip(file);
        const output = await buildNappPackage(project);
        packageFile = new File([output.blob], output.fileName, { type: "application/zip" });
        if (output.warnings.length) setError("Build selesai dengan " + output.warnings.length + " peringatan. Paket diteruskan ke Global NAPP Store.");
      } else if (file.name.toLowerCase().endsWith(".napp")) {
        await inspectNappArchive(file);
        packageFile = file;
      } else {
        throw new Error("Pilih project .zip atau paket .napp.");
      }
      onPackageReady(packageFile);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Build atau validasi paket gagal.");
    } finally {
      setBusy(false);
    }
  }

  async function publishDirectoryPackage(entry: FsEntry) {
    if (entry.handle.kind !== "file") return;
    try {
      const file = await entry.handle.getFile();
      await sendPackageToGlobalStore(file);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read this package.");
    }
  }

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    try { for (const file of Array.from(list)) await saveFile(file); await refreshStored(); }
    catch { setError("Could not save imported files in browser storage."); }
    finally { setBusy(false); if (picker.current) picker.current.value = ""; }
  }
  async function downloadStored(file: StoredFile) {
    const url = URL.createObjectURL(file.blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.name; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function removeStored(file: StoredFile) {
    if (!window.confirm("Delete " + file.name + " from NexOS browser storage?")) return;
    await removeStoredFile(file.id); await refreshStored();
  }

  return <section className="file-manager">
    <div className="fm-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> INSTALLED APPS</button><span className="fm-local"><HardDrive size={14}/> USER STORAGE</span></div>
    <div className="fm-hero"><div><p className="eyebrow">SYSTEM APPLICATION / 04</p><h1>FILE <em>MANAGER.</em></h1><p>Browse and manage files in a folder you explicitly grant NexOS access to.</p></div><div className="fm-count"><strong>{entries.length.toString().padStart(2,"0")}</strong><span>ITEMS<br/>HERE</span></div></div>
    <div className="fm-storage-bar">
      <div><span className="section-kicker">USER STORAGE ACCESS</span><strong>{root ? root.name : "NO FOLDER CONNECTED"}</strong><small>{root ? permissionNeeded ? "Saved folder found. Restore access without selecting it again." : "Permission is limited to the folder selected by you." : "Choose a folder to browse its files and subfolders."}</small></div>
      {permissionNeeded && root && <button className="install-button" disabled={busy} onClick={() => void restoreFolderAccess()}><HardDrive size={16}/>{busy ? "RESTORING..." : "RESTORE ACCESS"}</button>}<button className="install-button" disabled={busy || !supported} onClick={() => void connectFolder()}><HardDrive size={16}/>{busy ? "CONNECTING..." : root ? "CHANGE FOLDER" : "CONNECT FOLDER"}</button>
    </div>
    {!supported && <p className="fm-error">This browser does not support direct folder access. You can still import individual files below.</p>}
    {error && <p className="fm-error">{error}</p>}
    {root && <><div className="fm-actions"><label className="search-box"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="SEARCH CURRENT FOLDER"/></label><button className="outline-button fm-folder-create" disabled={busy || !current} onClick={() => void createFolder()}><FolderPlus size={15}/> NEW FOLDER</button><button className="fm-action" disabled={busy || path.length === 0} onClick={() => void goUp()} aria-label="Go to parent folder"><ArrowLeft size={17}/></button><button className="fm-action" disabled={busy || !current} onClick={() => current && void readDirectory(current)} aria-label="Refresh folder"><RefreshCw size={16}/></button></div>
      <div className="fm-breadcrumb"><button onClick={() => { setPath([]); void readDirectory(root); }}>{root.name}</button>{path.map((folder,index)=><span key={index}> / {folder.name}</span>)}{current && current !== root && <span> / {current.name}</span>}</div>
      <div className="fm-section"><div><span className="section-kicker">CONNECTED DIRECTORY</span><h2>FOLDER <b>CONTENTS</b></h2></div><span className="app-count">{entries.length} ITEMS</span></div>
      {visible.length ? <div className="fm-list">{visible.map(entry=><article className="fm-row" key={entry.name}><span className="fm-file-icon">{entry.handle.kind === "directory" ? <Folder size={21}/> : <FileGlyph type={(entry.handle as FsFileHandle).name.split(".").pop()?.toLowerCase() === "pdf" ? "application/pdf" : ""}/>}</span><button className="fm-entry-open" onClick={() => entry.handle.kind === "directory" ? void navigate(entry.handle) : void downloadHandle(entry.handle as FsFileHandle)}><strong>{entry.name}</strong><small>{entry.handle.kind === "directory" ? "FOLDER · OPEN" : "FILE · DOWNLOAD"}</small></button>{entry.handle.kind === "file" && /\.(zip|napp)$/i.test(entry.name) && <button className="fm-publish-action" disabled={busy} onClick={() => void publishDirectoryPackage(entry)}><Upload size={14}/>{busy ? "BUILDING..." : entry.name.toLowerCase().endsWith(".zip") ? "BUILD & PUBLISH" : "PUBLISH"}</button>}<button className="fm-action danger" onClick={() => void deleteEntry(entry)} aria-label={"Delete "+entry.name}><Trash2 size={16}/></button></article>)}</div> : <div className="fm-empty"><Folder size={31}/><strong>{query ? "NO MATCHING ITEMS" : "THIS FOLDER IS EMPTY"}</strong><span>{query ? "Try another search term." : "Create a folder or add files from your device."}</span></div>}</>}
    <div className="fm-section fm-import-heading"><div><span className="section-kicker">BROWSER-LOCAL FALLBACK</span><h2>IMPORTED <b>FILES</b></h2></div><span className="app-count">{files.length} FILES</span></div>
    <div className="fm-actions"><label className="search-box"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="SEARCH IMPORTED FILES"/></label><button className="install-button" disabled={busy} onClick={()=>picker.current?.click()}><Upload size={16}/>{busy ? "SAVING..." : "IMPORT FILES"}</button><input ref={picker} className="file-input" type="file" multiple onChange={e=>void upload(e.target.files)}/></div>
    {visibleStored.length ? <div className="fm-list">{visibleStored.map(file=><article className="fm-row" key={file.id}><span className="fm-file-icon"><FileGlyph type={file.type}/></span><div className="fm-file-info"><strong>{file.name}</strong><small>{formatSize(file.size)} · {new Date(file.modified).toLocaleDateString()}</small></div><button className="fm-action" onClick={()=>void downloadStored(file)} aria-label={"Download "+file.name}><Download size={17}/></button><button className="fm-action danger" onClick={()=>void removeStored(file)} aria-label={"Delete "+file.name}><Trash2 size={17}/></button></article>)}</div> : <div className="fm-empty"><FileIcon size={27}/><strong>NO IMPORTED FILES</strong><span>Imported files are stored separately in this browser profile.</span></div>}
    <footer className="fm-foot"><HardDrive size={14}/> Direct access is limited to the folder you select and authorize. Browser support varies; imported files remain in NexOS browser storage.</footer>
  </section>;
}
