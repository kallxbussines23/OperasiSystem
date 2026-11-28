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
  const parts = entryPath.split("/").slice(0, -1);
  for (const segment of value.split(/[?#]/)[0].split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") { if (!parts.length) throw new Error("Asset path keluar dari folder app."); parts.pop(); }
    else parts.push(decodeURIComponent(segment));
  }
  return parts.join("/");
}
function addToHead(html: string, content: string): string {
  return /<\/head\s*>/i.test(html) ? html.replace(/<\/head\s*>/i, content + "</head>") : content + html;
}

export async function buildRuntimeDocument(app: InstalledNapp): Promise<RuntimeDocument> {
  const entry = app.files.find((file) => file.path === app.manifest.entry);
  if (!entry) throw new Error("Manifest entry tidak ditemukan di paket.");
  const assetUrls: string[] = [];
  const byPath = new Map(app.files.map((file) => [file.path, file]));
  const entryPath = app.manifest.entry.replace(/^app\//, "");
  const scriptEntries: string[] = [];
  let html = (await entry.blob.text()).replace(SCRIPT, (_full, attrs: string, inline: string) => {
    const src = attribute(attrs, "src");
    if (src) {
      if (/^(?:https?:|\/\/|data:|blob:)/i.test(src)) throw new Error("Script eksternal tidak diizinkan di NAPP.");
      scriptEntries.push(resolveLocalPath(src, entryPath));
    } else if (inline.trim()) throw new Error("Script inline di HTML belum didukung. Pindahkan ke file JS/TS lokal.");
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
  const conventional = ["main.tsx","main.ts","main.jsx","main.js","index.tsx","index.ts","index.jsx","index.js","logic.ts","logic.js"];
  if (!scriptEntries.length) {
    const fallback = conventional.find((path) => byPath.has("app/" + path) || byPath.has(path));
    if (fallback) scriptEntries.push(fallback);
  }
  const normalizedFiles = app.files.map((file) => ({ ...file, path: file.path.replace(/^app\//, "") }));
  for (const path of styleEntries) if (!byPath.has(path) && !byPath.has("app/" + path)) throw new Error(`Stylesheet tidak ditemukan: ${path}`);
  const bundleEntries = [...scriptEntries, ...styleEntries];
  const bundle = bundleEntries.length ? await bundleNappSources(normalizedFiles, bundleEntries) : { code: "", css: "", warnings: [] };
  const cssParts = bundle.css ? [bundle.css] : [];

  for (const file of app.files) {
    if (file.path === app.manifest.entry || file.path === "manifest.json" || /\.(?:mjs|js|jsx|ts|tsx|css|html)$/i.test(file.path)) continue;
    const url = URL.createObjectURL(file.blob);
    assetUrls.push(url);
    const relative = file.path.replace(/^app\//, "");
    for (const candidate of [relative, "./" + relative]) {
      const escaped = candidate.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&");
      html = html.replace(new RegExp(`(["'])${escaped}\\\\1`, "g"), (_match, quote: string) => quote + url + quote);
    }
  }

  const vendorResponse = await fetch(new URL(import.meta.env.BASE_URL + "napp-vendor.js", window.location.href));
  if (!vendorResponse.ok) throw new Error("React runtime vendor tidak ditemukan. Coba build ulang NexOS.");
  const vendorUrl = URL.createObjectURL(new Blob([await vendorResponse.text()], { type: "text/javascript" }));
  assetUrls.push(vendorUrl);
  const appId = JSON.stringify(app.id);
  const permissions = JSON.stringify(app.manifest.permissions);
  const bootstrap = `<script src="${escapeAttribute(vendorUrl)}"></script><script>
(function(){
const appId=${appId}, allowed=${permissions}; let seq=0; const pending=new Map();
function request(action,key,value){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});parent.postMessage({channel:"NEXOS_NAPP",appId,id,action,key,value},"*");setTimeout(()=>{const item=pending.get(id);if(item){pending.delete(id);item.reject(new Error("NexOS bridge timeout"));}},5000);});}
addEventListener("message",event=>{const data=event.data;if(!data||data.channel!=="NEXOS_NAPP_RESULT"||data.appId!==appId)return;const item=pending.get(data.id);if(!item)return;pending.delete(data.id);data.error?item.reject(new Error(data.error)):item.resolve(data.value);});
window.NexOS=Object.freeze({app:Object.freeze({id:appId,permissions:allowed}),storage:allowed.includes("storage")?Object.freeze({get:key=>request("get",String(key)),set:(key,value)=>request("set",String(key),value),remove:key=>request("remove",String(key))}):undefined});
})();
</script><script>${bundle.code.replace(/<\/script/gi, "<\\/script")}</script>`;
  const styles = cssParts.length ? `<style>${cssParts.join("\n").replace(/<\/style/gi, "<\\/style")}</style>` : "";
  const allowsNetwork = app.manifest.networkAccess === "optional" || app.manifest.networkAccess === "required" || app.manifest.networkRequired === true;
  const connectSources = allowsNetwork ? "https: wss:" : "'none'";
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' blob:; style-src \'unsafe-inline\' data: blob:; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src ' + connectSources + '; form-action \'none\'; object-src \'none\'; base-uri \'none\'; frame-src \'none\'">';
  html = addToHead(html.replace(/<base\b[^>]*>/gi, ""), csp + styles);
  html = /<\/body\s*>/i.test(html) ? html.replace(/<\/body\s*>/i, bootstrap + "</body>") : html + bootstrap;
  return { html, assetUrls };
}
