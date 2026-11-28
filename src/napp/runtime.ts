import type { InstalledNapp } from "./types";
import { bundleNappSources } from "./compiler";

export interface RuntimeDocument { html: string; assetUrls: string[]; }
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const STYLE_LINK = /<link\b([^>]*rel=["']?stylesheet["']?[^>]*)>/gi;

function attribute(source: string, name: string): string | undefined {
  const match = source.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match?.[1] ?? match?.[2] ?? match?.[3];
}
function escapeAttribute(value: string): string { return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;"); }
function resolveLocalPath(value: string, entryPath: string): string {
  const base = entryPath.split("/").slice(0, -1);
  const parts = [...base];
  for (const segment of value.split(/[?#]/)[0].split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") { if (!parts.length) throw new Error("Asset path keluar dari folder app."); parts.pop(); }
    else parts.push(decodeURIComponent(segment));
  }
  return parts.join("/");
}
function addToHead(html: string, content: string): string {
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, content + "</head>");
  return content + html;
}

export async function buildRuntimeDocument(app: InstalledNapp): Promise<RuntimeDocument> {
  const entry = app.files.find((file) => file.path === app.manifest.entry);
  if (!entry) throw new Error("Manifest entry tidak ditemukan di paket.");
  const assetUrls: string[] = [];
  const byPath = new Map(app.files.map((file) => [file.path, file]));
  const entryPath = app.manifest.entry.replace(/^app\//, "");
  const htmlSource = await entry.blob.text();
  const scriptEntries: string[] = [];
  let html = htmlSource.replace(SCRIPT, (_full, attrs: string, inline: string) => {
    const src = attribute(attrs, "src");
    if (src) {
      if (/^(?:https?:|\/\/|data:|blob:)/i.test(src)) throw new Error("Script eksternal tidak diizinkan di NAPP.");
      scriptEntries.push(resolveLocalPath(src, entryPath));
    } else if (inline.trim()) {
      throw new Error("Script inline di HTML belum didukung. Pindahkan ke file JS/TS lokal.");
    }
    return "";
  });
  const styleEntries: string[] = [];
  html = html.replace(STYLE_LINK, (_full, attrs: string) => {
    const href = attribute(attrs, "href");
    if (href) {
      if (/^(?:https?:|\/\/|data:|blob:)/i.test(href)) throw new Error("Stylesheet eksternal tidak diizinkan di NAPP.");
      styleEntries.push(resolveLocalPath(href, entryPath));
    }
    return "";
  });
  const conventional = ["main.tsx", "main.ts", "main.jsx", "main.js", "index.tsx", "index.ts", "index.jsx", "index.js", "logic.ts", "logic.js"];
  if (!scriptEntries.length) {
    const fallback = conventional.find((path) => byPath.has("app/" + path) || byPath.has(path));
    if (fallback) scriptEntries.push(fallback);
  }
  const normalizedFiles = app.files.map((file) => ({ ...file, path: file.path.replace(/^app\//, "") }));
  const bundle = scriptEntries.length
    ? await bundleNappSources(normalizedFiles, scriptEntries)
    : { code: "", css: "", warnings: [] };
  const cssParts: string[] = [];
  for (const path of styleEntries) {
    const file = byPath.get(path) ?? byPath.get("app/" + path);
    if (!file) throw new Error(`Stylesheet tidak ditemukan: ${path}`);
    cssParts.push(await file.blob.text());
  }
  if (bundle.css) cssParts.push(bundle.css);
  for (const file of app.files) {
    if (file.path === app.manifest.entry || file.path === "manifest.json" || /\.(?:mjs|js|jsx|ts|tsx|css|html)$/i.test(file.path)) continue;
    const url = URL.createObjectURL(file.blob);
    assetUrls.push(url);
    const relative = file.path.replace(/^app\//, "");
    html = html.replace(new RegExp(`(["'])${relative.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1`, "g"), (_match, quote: string) => quote + url + quote);
  }
  const bootstrap = `<script src="${escapeAttribute(new URL("napp-vendor.js", import.meta.env.BASE_URL, window.location.href).href)}"></script><script>window.NexOS=Object.freeze({app:Object.freeze({id:${JSON.stringify(app.id)},permissions:${JSON.stringify(app.manifest.permissions)}}),storage:${app.manifest.permissions.includes("storage") ? "Object.freeze({get:key=>parent.postMessage({channel:'NEXOS_NAPP',appId:" + JSON.stringify(app.id) + ",action:'get',key:String(key)},'*'),set:(key,value)=>parent.postMessage({channel:'NEXOS_NAPP',appId:" + JSON.stringify(app.id) + ",action:'set',key:String(key),value},'*'),remove:key=>parent.postMessage({channel:'NEXOS_NAPP',appId:" + JSON.stringify(app.id) + ",action:'remove',key:String(key)},'*')})" : "undefined"}});</script><script>${bundle.code.replace(/<\/script/gi, "<\\/script")}</script>`;
  const styles = cssParts.length ? `<style>${cssParts.join("\n").replace(/<\/style/gi, "<\\/style")}</style>` : "";
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' blob:; style-src \'unsafe-inline\'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; object-src \'none\'; base-uri \'none\'; frame-src \'none\'">';
  html = html.replace(/<base\b[^>]*>/gi, "");
  html = addToHead(html, csp + styles);
  html = /<\/body\s*>/i.test(html) ? html.replace(/<\/body\s*>/i, bootstrap + "</body>") : html + bootstrap;
  return { html, assetUrls };
}
