import { useRef, useState } from "react";
import { ArrowLeft, FileCode2, FileJson, FolderUp, PackageCheck, X } from "lucide-react";
import { buildNappPackage } from "./napp/builder";
import "./builder.css";

interface Props { onBack: () => void; onNotice: (kind: "success" | "error", message: string) => void; }
export default function NappBuilder({ onBack, onNotice }: Props) {
  const manifestRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<HTMLInputElement>(null);
  const [manifestFile, setManifestFile] = useState<File | null>(null);
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; name: string; warnings: string[] } | null>(null);
  async function build() {
    if (!manifestFile || !sourceFiles.length) { onNotice("error", "Pilih manifest.json dan folder source aplikasi terlebih dahulu."); return; }
    setBusy(true); setResult(null);
    try {
      const output = await buildNappPackage({ manifestText: await manifestFile.text(), sourceFiles });
      setResult({ url: URL.createObjectURL(output.blob), name: output.fileName, warnings: output.warnings });
      onNotice("success", "Build selesai. Paket .napp siap diunduh.");
    } catch (error) { onNotice("error", error instanceof Error ? error.message : "Build NAPP gagal."); }
    finally { setBusy(false); }
  }
  return <section className="builder-view">
    <div className="builder-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17} /> HOME</button><span className="builder-code">NEXOS TOOLCHAIN / 01</span></div>
    <div className="builder-hero"><p className="eyebrow"><span className="eyebrow-mark">✳</span> DEVELOPER WORKSPACE</p><h1>NAPP <em>BUILD.</em></h1><p className="builder-intro">Upload manifest dan source project. NexOS akan compile dependency runtime dan membungkus hasilnya menjadi paket aplikasi.</p></div>
    <div className="builder-steps"><div><b>01</b><span>MANIFEST</span></div><div><b>02</b><span>SOURCE FILES</span></div><div><b>03</b><span>COMPILE & PACKAGE</span></div></div>
    <div className="builder-upload-grid">
      <article className="builder-upload"><div className="builder-upload-icon"><FileJson size={23} /></div><div><h2>MANIFEST.JSON</h2><p>Metadata, app ID, version, entry, icon, dan permission.</p></div><button className="outline-button" onClick={() => manifestRef.current?.click()}>{manifestFile ? "CHANGE FILE" : "SELECT MANIFEST"}</button><input ref={manifestRef} className="file-input" type="file" accept=".json,application/json" onChange={(event) => { setManifestFile(event.target.files?.[0] ?? null); setResult(null); }} /><span className="builder-file-name">{manifestFile?.name ?? "NO FILE SELECTED"}</span></article>
      <article className="builder-upload"><div className="builder-upload-icon"><FolderUp size={23} /></div><div><h2>APP SOURCE</h2><p>Folder berisi app.html, style CSS, logic JS/TS/JSX, dan assets.</p></div><button className="outline-button" onClick={() => sourceRef.current?.click()}>{sourceFiles.length ? "CHANGE FOLDER" : "SELECT FOLDER"}</button><input ref={(node) => { sourceRef.current = node; node?.setAttribute("webkitdirectory", ""); }} className="file-input" type="file" multiple onChange={(event) => { setSourceFiles(Array.from(event.target.files ?? [])); setResult(null); }} /><span className="builder-file-name">{sourceFiles.length ? `${sourceFiles.length} FILES SELECTED` : "NO SOURCE SELECTED"}</span></article>
    </div>
    <div className="builder-format"><FileCode2 size={17} /><span>SUPPORTED</span><b>HTML</b><b>CSS</b><b>JS</b><b>TS</b><b>JSX</b><b>TSX</b><b>LOCAL ASSETS</b></div>
    <div className="builder-actions"><button className="install-button" onClick={() => void build()} disabled={busy}><PackageCheck size={18} />{busy ? "BUILDING PACKAGE..." : "BUILD .NAPP PACKAGE"}</button></div>
    {result && <div className="build-result"><div><PackageCheck size={21} /><div><strong>BUILD SUCCESSFUL</strong><span>{result.name}</span>{result.warnings.length > 0 && <small>{result.warnings.length} compiler warning(s)</small>}</div></div><a className="outline-button" href={result.url} download={result.name}>DOWNLOAD NAPP</a><button className="icon-button" onClick={() => { URL.revokeObjectURL(result.url); setResult(null); }} aria-label="Tutup hasil build"><X size={16} /></button></div>}
    <div className="builder-note"><b>BUILD RULES</b><p>Script dan stylesheet harus berupa file lokal yang direferensikan dari app.html. Library React disediakan NexOS. Dependency npm eksternal harus disertakan sebagai source lokal. Network request dari aplikasi tetap dibatasi oleh sandbox runtime.</p></div>
  </section>;
}
