import { useRef, useState } from "react";
import { ArrowLeft, FileArchive, FileCode2, FileJson, Files, PackageCheck, X } from "lucide-react";
import { buildNappPackage, readNappProjectZip, type BuildSourceFile } from "./napp/builder";
import "./builder.css";

interface Props { onBack: () => void; onNotice: (kind: "success" | "error", message: string) => void; }
export default function NappBuilder({ onBack, onNotice }: Props) {
  const zipRef = useRef<HTMLInputElement>(null);
  const manifestRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<HTMLInputElement>(null);
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [manifestFile, setManifestFile] = useState<File | null>(null);
  const [sourceFiles, setSourceFiles] = useState<BuildSourceFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; name: string; warnings: string[] } | null>(null);
  async function build() {
    if (!zipFile && (!manifestFile || !sourceFiles.length)) { onNotice("error", "Upload ZIP project atau pilih manifest dan source files."); return; }
    setBusy(true); setResult(null);
    try {
      const project = zipFile ? await readNappProjectZip(zipFile) : { manifestText: await manifestFile!.text(), sourceFiles };
      const output = await buildNappPackage(project);
      setResult({ url: URL.createObjectURL(output.blob), name: output.fileName, warnings: output.warnings });
      onNotice("success", "Build selesai. Paket .napp siap diunduh.");
    } catch (error) { onNotice("error", error instanceof Error ? error.message : "Build NAPP gagal."); }
    finally { setBusy(false); }
  }
  return <section className="builder-view">
    <div className="builder-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17} /> HOME</button><span className="builder-code">NEXOS TOOLCHAIN / 01</span></div>
    <div className="builder-hero"><p className="eyebrow"><span className="eyebrow-mark">✳</span> DEVELOPER WORKSPACE</p><h1>NAPP <em>BUILD.</em></h1><p className="builder-intro">Upload satu ZIP project atau pilih file secara manual. NexOS akan membaca struktur, compile source, dan mengemas runtime menjadi aplikasi.</p></div>
    <div className="builder-steps"><div><b>01</b><span>PROJECT INPUT</span></div><div><b>02</b><span>VALIDATE & COMPILE</span></div><div><b>03</b><span>PACKAGE .NAPP</span></div></div>
    <article className="builder-upload builder-zip-upload"><div className="builder-upload-icon"><FileArchive size={24} /></div><div><h2>UPLOAD PROJECT ZIP</h2><p>ZIP berisi manifest.json, app.html, style, logic, dan assets. NexOS akan mendeteksi folder project otomatis.</p></div><button className="outline-button" onClick={() => zipRef.current?.click()}>{zipFile ? "CHANGE ZIP" : "SELECT PROJECT ZIP"}</button><input ref={zipRef} className="file-input" type="file" accept=".zip,application/zip" onChange={(event) => { setZipFile(event.target.files?.[0] ?? null); setResult(null); }} /><span className="builder-file-name">{zipFile?.name ?? "NO ZIP SELECTED"}</span></article>
    <div className="builder-manual-heading"><span>OR USE MANUAL INPUT</span></div>
    <div className="builder-upload-grid">
      <article className="builder-upload"><div className="builder-upload-icon"><FileJson size={23} /></div><div><h2>MANIFEST.JSON</h2><p>Metadata, app ID, version, entry, icon, dan permission.</p></div><button className="outline-button" onClick={() => manifestRef.current?.click()}>{manifestFile ? "CHANGE FILE" : "SELECT MANIFEST"}</button><input ref={manifestRef} className="file-input" type="file" accept=".json,application/json" onChange={(event) => { setManifestFile(event.target.files?.[0] ?? null); setZipFile(null); setResult(null); }} /><span className="builder-file-name">{manifestFile?.name ?? "NO FILE SELECTED"}</span></article>
      <article className="builder-upload"><div className="builder-upload-icon"><Files size={23} /></div><div><h2>APP SOURCE FILES</h2><p>Pilih app.html, style CSS, logic JS/TS/JSX, dan assets sekaligus.</p></div><button className="outline-button" onClick={() => sourceRef.current?.click()}>{sourceFiles.length ? "CHANGE FILES" : "SELECT SOURCE FILES"}</button><input ref={sourceRef} className="file-input" type="file" multiple onChange={(event) => { setSourceFiles(Array.from(event.target.files ?? []) as BuildSourceFile[]); setZipFile(null); setResult(null); }} /><span className="builder-file-name">{sourceFiles.length ? sourceFiles.length + " FILES SELECTED" : "NO SOURCE SELECTED"}</span></article>
    </div>
    <div className="builder-format"><FileCode2 size={17} /><span>SUPPORTED</span><b>HTML</b><b>CSS</b><b>JS</b><b>TS</b><b>JSX</b><b>TSX</b><b>LOCAL ASSETS</b></div>
    <div className="builder-actions"><button className="install-button" onClick={() => void build()} disabled={busy}><PackageCheck size={18} />{busy ? "READING & BUILDING..." : "BUILD .NAPP PACKAGE"}</button></div>
    {result && <div className="build-result"><div><PackageCheck size={21} /><div><strong>BUILD SUCCESSFUL</strong><span>{result.name}</span>{result.warnings.length > 0 && <small>{result.warnings.length} compiler warning(s)</small>}</div></div><a className="outline-button" href={result.url} download={result.name}>DOWNLOAD NAPP</a><button className="icon-button" onClick={() => { URL.revokeObjectURL(result.url); setResult(null); }} aria-label="Tutup hasil build"><X size={16} /></button></div>}
    <div className="builder-note"><b>ZIP STRUCTURE</b><p>Contoh: project/manifest.json, project/app.html, project/style.css, project/logic.ts, project/assets/. ZIP boleh memiliki satu folder pembungkus di bagian terluar. Script dan stylesheet harus direferensikan dari app.html atau memakai nama entry konvensional. Dependency npm eksternal harus disertakan sebagai source lokal.</p></div>
  </section>;
}
