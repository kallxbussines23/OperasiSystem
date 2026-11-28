import type { InstalledNapp } from "./types";
import { compileNappSource } from "./compiler";

const SCRIPT_EXTENSIONS = /\.(?:mjs|js|jsx|ts|tsx)$/i;
const STYLE_ORDER = (path: string) => path.endsWith("/style.jsx") ? 0 : path.endsWith("/logic.ts") ? 1 : 2;

export interface RuntimeDocument {
  html: string;
  assetUrls: string[];
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function injectIntoDocument(source: string, scripts: string, policy: string): string {
  const csp = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(policy)}">`;
  const safeSource = source.replace(/<base\b[^>]*>/gi, "");
  if (/<head\b[^>]*>/i.test(safeSource)) {
    return safeSource.replace(/<head\b[^>]*>/i, (head) => head + csp)
      .replace(/<\/body\s*>/i, scripts + "</body>");
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${csp}</head><body>${safeSource}${scripts}</body></html>`;
}

export async function buildRuntimeDocument(app: InstalledNapp): Promise<RuntimeDocument> {
  const entry = app.files.find((file) => file.path === app.manifest.entry);
  if (!entry) throw new Error("Manifest entry tidak ditemukan di paket.");

  const assetUrls: string[] = [];
  const assetMap = new Map<string, string>();
  for (const file of app.files) {
    if (file.path === app.manifest.entry || file.path === "manifest.json") continue;
    if (SCRIPT_EXTENSIONS.test(file.path) || file.path.endsWith(".html")) continue;
    const url = URL.createObjectURL(file.blob);
    assetUrls.push(url);
    assetMap.set(file.path.replace(/^app\//, ""), url);
    assetMap.set(file.path, url);
  }

  let html = await entry.blob.text();
  for (const [path, url] of assetMap) {
    const escapedPath = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    html = html.replace(new RegExp(`(["'])${escapedPath}\\1`, "g"), (_match, quote: string) => quote + url + quote);
  }

  const sourceFiles = app.files
    .filter((file) => SCRIPT_EXTENSIONS.test(file.path) && file.path !== app.manifest.entry)
    .sort((a, b) => STYLE_ORDER(a.path) - STYLE_ORDER(b.path));
  const compiled: string[] = [];
  for (const file of sourceFiles) {
    const source = await file.blob.text();
    const result = await compileNappSource(file.path, source);
    if (result.warnings.length) console.warn(`[NAPP:${app.id}] ${file.path}`, result.warnings);
    compiled.push(`/* NAPP SOURCE: ${file.path.replace(/\*\//g, "")} */\n${result.code}`);
  }

  const bootstrap = `(function(){\n"use strict";\nconst appId=${JSON.stringify(app.id)};\nconst allowed=${JSON.stringify(app.manifest.permissions)};\nlet seq=0;const pending=new Map();\nfunction request(action,key,value){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});parent.postMessage({channel:"NEXOS_NAPP",appId,id,action,key,value},"*");setTimeout(()=>{const item=pending.get(id);if(item){pending.delete(id);item.reject(new Error("NexOS bridge timeout"));}},5000);});}\naddEventListener("message",event=>{const data=event.data;if(!data||data.channel!=="NEXOS_NAPP_RESULT"||data.appId!==appId)return;const item=pending.get(data.id);if(!item)return;pending.delete(data.id);data.error?item.reject(new Error(data.error)):item.resolve(data.value);});\nwindow.NexOS=Object.freeze({app:Object.freeze({id:appId,permissions:allowed}),storage:allowed.includes("storage")?Object.freeze({get:key=>request("get",String(key)),set:(key,value)=>request("set",String(key),value),remove:key=>request("remove",String(key))}):undefined});\n})();`;
  const policy = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; object-src 'none'; base-uri 'none'; frame-src 'none'";
  const scripts = `<script>${bootstrap}</script><script>${compiled.join("\n")}</script>`;
  return { html: injectIntoDocument(html, scripts, policy), assetUrls };
}
