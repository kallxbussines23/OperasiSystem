import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, File, FileImage, FileText, Folder, FolderPlus, HardDrive, Search, Trash2, Upload, X } from "lucide-react";

type StoredFile = { id: string; name: string; type: string; size: number; modified: number; blob: Blob };
const DB = "nexos-file-manager";
const STORE = "files";
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" }); };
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
async function removeFile(id: string): Promise<void> {
  const db = await openDb();
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).delete(id); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }); } finally { db.close(); }
}
function formatSize(size: number): string { return size < 1024 ? size + " B" : size < 1048576 ? (size / 1024).toFixed(1) + " KB" : (size / 1048576).toFixed(1) + " MB"; }
function FileGlyph({ type }: { type: string }) { return type.startsWith("image/") ? <FileImage size={21}/> : type.startsWith("text/") || type.includes("pdf") ? <FileText size={21}/> : <File size={21}/>; }

export default function FileManager({ onBack }: { onBack: () => void }) {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  async function refresh() { try { setFiles(await allFiles()); setError(""); } catch { setError("Local file storage is unavailable in this browser."); } }
  useEffect(() => { void refresh(); }, []);
  const visible = useMemo(() => files.filter(file => file.name.toLowerCase().includes(query.toLowerCase())), [files, query]);
  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    try { for (const file of Array.from(list)) await saveFile(file); await refresh(); }
    catch { setError("Could not save one or more files. Check available browser storage."); }
    finally { setBusy(false); if (picker.current) picker.current.value = ""; }
  }
  async function download(file: StoredFile) {
    const url = URL.createObjectURL(file.blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.name; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function remove(file: StoredFile) {
    if (!window.confirm("Delete " + file.name + " from NexOS File Manager?")) return;
    await removeFile(file.id); await refresh();
  }
  return <section className="file-manager">
    <div className="fm-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> INSTALLED APPS</button><span className="fm-local"><HardDrive size={14}/> LOCAL STORAGE</span></div>
    <div className="fm-hero"><div><p className="eyebrow">SYSTEM APPLICATION / 04</p><h1>FILE <em>MANAGER.</em></h1><p>Manage files saved inside this NexOS browser profile.</p></div><div className="fm-count"><strong>{files.length.toString().padStart(2,"0")}</strong><span>FILES<br/>SAVED</span></div></div>
    <div className="fm-actions"><label className="search-box"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="SEARCH FILES"/></label><button className="install-button" disabled={busy} onClick={()=>picker.current?.click()}><Upload size={16}/>{busy ? "SAVING..." : "IMPORT FILES"}</button><input ref={picker} className="file-input" type="file" multiple onChange={e=>void upload(e.target.files)}/></div>
    {error && <p className="fm-error">{error}</p>}
    <div className="fm-section"><div><span className="section-kicker">STORAGE / BROWSER DATABASE</span><h2>MY <b>FILES</b></h2></div><span className="app-count">{formatSize(files.reduce((n,f)=>n+f.size,0))} USED</span></div>
    {visible.length ? <div className="fm-list">{visible.map(file=><article className="fm-row" key={file.id}><span className="fm-file-icon"><FileGlyph type={file.type}/></span><div className="fm-file-info"><strong>{file.name}</strong><small>{formatSize(file.size)} · {new Date(file.modified).toLocaleDateString()}</small></div><button className="fm-action" onClick={()=>void download(file)} aria-label={"Download "+file.name}><Download size={17}/></button><button className="fm-action danger" onClick={()=>void remove(file)} aria-label={"Delete "+file.name}><Trash2 size={17}/></button></article>)}</div> : <div className="fm-empty"><Folder size={31}/><strong>{query ? "NO MATCHING FILES" : "YOUR STORAGE IS EMPTY"}</strong><span>{query ? "Try another search term." : "Import files to keep them in this browser profile."}</span></div>}
    <footer className="fm-foot"><HardDrive size={14}/> Files stay in this browser's local storage. Clearing browser data may remove them.</footer>
  </section>;
}
