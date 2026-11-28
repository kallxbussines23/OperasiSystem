import JSZip from "jszip";
import { bundleNappSources } from "./compiler";
import { validateManifest } from "./manifest";
import type { NappFile } from "./types";

export type BuildSourceFile = File & { relativePath?: string };
export interface BuildInput { manifestText: string; sourceFiles: BuildSourceFile[]; }
export interface BuildOutput { blob: Blob; fileName: string; warnings: string[]; }
const MAX_ARCHIVE = 50 * 1024 * 1024;
const MAX_EXPANDED = 100 * 1024 * 1024;
const MAX_FILES = 200;
const MAX_FILE = 25 * 1024 * 1024;

function safeRelativePath(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/");
  if (!normalized || /^[a-z]:/i.test(normalized) || segments.some((part) => !part || part === "." || part === "..")) throw new Error("Path file tidak aman: " + path);
  return normalized;
}
function sourcePath(file: BuildSourceFile): string {
  return safeRelativePath(file.relativePath || file.webkitRelativePath || file.name);
}
function localPath(source: string): string {
  if (/^(?:https?:|\/\/|data:|blob:)/i.test(source)) throw new Error("Build NAPP hanya menerima dependency lokal, bukan URL eksternal.");
  const parts: string[] = [];
  for (const part of source.split(/[?#]/)[0].split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) throw new Error("Path dependency keluar dari folder app."); parts.pop(); }
    else parts.push(decodeURIComponent(part));
  }
  return parts.join("/");
}
function attr(source: string, name: string): string | undefined {
  const match = source.match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

export async function readNappProjectZip(file: File): Promise<{ manifestText: string; sourceFiles: BuildSourceFile[] }> {
  if (file.size > MAX_ARCHIVE) throw new Error("ZIP project melebihi batas 50 MB.");
  if (!file.name.toLowerCase().endsWith(".zip")) throw new Error("File project harus berupa ZIP.");
  let archive: JSZip;
  try { archive = await JSZip.loadAsync(file, { checkCRC32: true, createFolders: false }); }
  catch { throw new Error("ZIP rusak atau tidak dapat dibaca."); }
  const entries = Object.values(archive.files).filter((entry) => !entry.dir);
  if (entries.length > MAX_FILES) throw new Error("ZIP berisi terlalu banyak file (maksimal 200).");
  const paths = entries.map((entry) => safeRelativePath(entry.name));
  if (new Set(paths).size !== paths.length) throw new Error("ZIP memiliki path file duplikat.");
  const manifests = paths.filter((path) => path.toLowerCase() === "manifest.json" || path.toLowerCase().endsWith("/manifest.json"));
  if (manifests.length !== 1) throw new Error("ZIP harus memiliki tepat satu manifest.json di root project.");
  const manifestPath = manifests[0];
  const root = manifestPath.slice(0, manifestPath.lastIndexOf("/") + 1);
  const selected = entries.filter((entry) => entry.name.startsWith(root));
  if (selected.length > MAX_FILES) throw new Error("Project memiliki terlalu banyak file.");
  let expanded = 0;
  const extracted: BuildSourceFile[] = [];
  let manifestText = "";
  for (const entry of selected) {
    const path = safeRelativePath(entry.name.slice(root.length));
    const reported = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    if (reported > MAX_FILE || expanded + reported > MAX_EXPANDED) throw new Error("Ukuran hasil ekstraksi ZIP melewati batas keamanan.");
    const blob = await entry.async("blob");
    if (blob.size > MAX_FILE || expanded + blob.size > MAX_EXPANDED) throw new Error("Ukuran hasil ekstraksi ZIP melewati batas keamanan.");
    expanded += blob.size;
    if (path.toLowerCase() === "manifest.json") manifestText = await blob.text();
    else {
      const extractedFile = new File([blob], path.split("/").pop() || "source", { type: blob.type });
      Object.defineProperty(extractedFile, "relativePath", { value: path });
      extracted.push(extractedFile as BuildSourceFile);
    }
  }
  if (!manifestText) throw new Error("manifest.json kosong atau tidak ditemukan.");
  return { manifestText, sourceFiles: extracted };
}

export async function buildNappPackage(input: BuildInput): Promise<BuildOutput> {
  let raw: unknown;
  try { raw = JSON.parse(input.manifestText); } catch { throw new Error("manifest.json bukan JSON yang valid."); }
  const validation = validateManifest(raw);
  if (!validation.manifest) throw new Error(validation.issues.map((issue) => issue.message).join(" "));
  const manifest = validation.manifest;
  const sourceMap = new Map<string, BuildSourceFile>();
  for (const file of input.sourceFiles) {
    const relative = sourcePath(file);
    const withoutRoot = relative.includes("/") ? relative.slice(relative.indexOf("/") + 1) : relative;
    if (withoutRoot.toLowerCase() === "manifest.json") continue;
    const path = withoutRoot.replace(/^app\//, "");
    if (sourceMap.has(path)) throw new Error("File duplikat: " + path);
    sourceMap.set(path, file);
  }
  const htmlPath = manifest.entry.replace(/^app\//, "");
  const htmlFile = sourceMap.get(htmlPath) ?? sourceMap.get("app.html");
  if (!htmlFile) throw new Error("Source harus menyertakan app.html sesuai entry manifest.");
  const htmlOriginal = await htmlFile.text();
  const scripts: string[] = [];
  const styles: string[] = [];
  let html = htmlOriginal.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_full, attrs: string, inline: string) => {
    const src = attr(attrs, "src");
    if (src) scripts.push(localPath(src));
    else if (inline.trim()) throw new Error("Pindahkan JavaScript inline ke file .js/.ts/.jsx/.tsx sebelum build.");
    return "";
  });
  html = html.replace(/<link\b([^>]*rel=["']?stylesheet["']?[^>]*)>/gi, (_full, attrs: string) => {
    const href = attr(attrs, "href");
    if (href) styles.push(localPath(href));
    return "";
  });
  const conventional = ["main.tsx","main.ts","main.jsx","main.js","index.tsx","index.ts","index.jsx","index.js","logic.ts","logic.js"];
  if (!scripts.length) {
    const fallback = conventional.find((path) => sourceMap.has(path));
    if (fallback) scripts.push(fallback);
  }
  if (!scripts.length) throw new Error("Tidak ada logic file. Tambahkan script src di app.html atau file main.tsx / logic.ts.");
  for (const path of [...scripts, ...styles]) if (!sourceMap.has(path)) throw new Error("File dependency tidak ditemukan: app/" + path);
  const nappFiles: NappFile[] = [...sourceMap.entries()].map(([path, file]) => ({ path: "app/" + path, blob: file, size: file.size }));
  const compiled = await bundleNappSources(nappFiles, [...new Set([...scripts, ...styles])]);
  const cssLink = compiled.css ? '<link rel="stylesheet" href="./nexos-build.css">' : "";
  const scriptTag = '<script src="./nexos-build.js"></script>';
  if (/<\/head\s*>/i.test(html)) html = html.replace(/<\/head\s*>/i, cssLink + "</head>");
  else html = cssLink + html;
  if (/<\/body\s*>/i.test(html)) html = html.replace(/<\/body\s*>/i, scriptTag + "</body>");
  else html += scriptTag;

  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify({ ...manifest, formatVersion: 1 }, null, 2));
  zip.file(manifest.entry, html);
  zip.file("app/nexos-build.js", compiled.code);
  if (compiled.css) zip.file("app/nexos-build.css", compiled.css);
  if (manifest.icon) {
    const icon = input.sourceFiles.find((file) => sourcePath(file).endsWith(manifest.icon!));
    if (!icon) throw new Error("Icon manifest tidak ditemukan: " + manifest.icon);
    zip.file(manifest.icon, icon);
  }
  for (const [path, file] of sourceMap) {
    if (path === htmlPath || path === "app.html" || /\.(?:mjs|js|jsx|ts|tsx|css)$/i.test(path)) continue;
    if (manifest.icon && path === manifest.icon) continue;
    zip.file("app/" + path, file);
  }
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
  if (blob.size > MAX_ARCHIVE) throw new Error("Hasil build melebihi batas paket 50 MB.");
  return { blob, fileName: manifest.id + "-" + manifest.version + ".napp", warnings: compiled.warnings };
}
