import { build, initialize } from "esbuild-wasm";
import wasmURL from "esbuild-wasm/esbuild.wasm?url";
import type { NappFile } from "./types";

let initialization: Promise<void> | undefined;
export type NappSourceKind = "js" | "jsx" | "ts" | "tsx";
export interface CompiledNappSource { code: string; css: string; warnings: string[]; }

export async function initializeNappCompiler(): Promise<void> {
  initialization ??= initialize({ wasmURL, worker: false }).catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  await initialization;
}

const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".css"];
function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) throw new Error("Import keluar dari folder app tidak diizinkan."); parts.pop(); }
    else parts.push(part);
  }
  return parts.join("/");
}
function resolvePackagePath(request: string, importer: string, files: Map<string, NappFile>): string {
  const base = normalize(request.startsWith(".") ? importer.split("/").slice(0, -1).concat(request).join("/") : request);
  const candidates = [base, ...EXTENSIONS.map((ext) => base + ext), ...EXTENSIONS.map((ext) => base + "/index" + ext)];
  const match = candidates.find((candidate) => files.has(candidate));
  if (!match) throw new Error(`Modul "${request}" tidak ditemukan di paket NAPP (dari ${importer}).`);
  return match;
}

export async function bundleNappSources(filesInput: NappFile[], entryPaths: string[]): Promise<CompiledNappSource> {
  await initializeNappCompiler();
  const files = new Map(filesInput.map((file) => [normalize(file.path.replace(/^app\//, "")), file]));
  const virtual = new Map<string, string>([
    ["nexos:react", `const React=window.__NEXOS_REACT__; export default React; export const createElement=React.createElement; export const Fragment=React.Fragment; export const useState=React.useState; export const useEffect=React.useEffect; export const useMemo=React.useMemo; export const useCallback=React.useCallback; export const useRef=React.useRef; export const useReducer=React.useReducer; export const useContext=React.useContext; export const createContext=React.createContext;`],
    ["nexos:react-dom", `const ReactDOM=window.__NEXOS_REACT_DOM_CLIENT__; export const createRoot=ReactDOM.createRoot; export const hydrateRoot=ReactDOM.hydrateRoot;`],
    ["nexos:jsx", `const React=window.__NEXOS_REACT__; export const Fragment=React.Fragment; export const jsx=(type,props,key)=>React.createElement(type,{...props,key}); export const jsxs=jsx; export const jsxDEV=jsx;`]
  ]);
  const entryImports = entryPaths.map((path) => `import "./${normalize(path)}";`).join("\n");
  const result = await build({
    stdin: { contents: entryImports, resolveDir: "app", sourcefile: "nexos-entry.ts", loader: "ts" },
    bundle: true, write: false, format: "iife", platform: "browser", target: "es2022",
    jsx: "automatic", jsxImportSource: "react",
    loader: { ".png": "dataurl", ".jpg": "dataurl", ".jpeg": "dataurl", ".gif": "dataurl", ".webp": "dataurl", ".svg": "dataurl", ".woff": "dataurl", ".woff2": "dataurl", ".ttf": "dataurl", ".mp3": "dataurl", ".mp4": "dataurl" },
    plugins: [{
      name: "napp-virtual-files",
      setup(plugin) {
        plugin.onResolve({ filter: /.*/ }, (args) => {
          if (args.path === "react" || args.path === "react-dom" || args.path === "react-dom/client" || args.path === "react/jsx-runtime" || args.path === "react/jsx-dev-runtime") {
            const key = args.path === "react" ? "nexos:react" : args.path.startsWith("react-dom") ? "nexos:react-dom" : "nexos:jsx";
            return { path: key, namespace: "napp-virtual" };
          }
          if (!args.path.startsWith(".") && !args.path.startsWith("/")) {
            return { errors: [{ text: `Dependency "${args.path}" belum tersedia. Masukkan library tersebut ke paket NAPP atau gunakan API React bawaan NexOS.` }] };
          }
          try { return { path: resolvePackagePath(args.path, args.importer || "nexos-entry.ts", files), namespace: "napp-files" }; }
          catch (error) { return { errors: [{ text: error instanceof Error ? error.message : "Import tidak valid." }] }; }
        });
        plugin.onLoad({ filter: /.*/, namespace: "napp-virtual" }, (args) => ({ contents: virtual.get(args.path) ?? "", loader: "js" }));
        plugin.onLoad({ filter: /.*/, namespace: "napp-files" }, async (args) => {
          const file = files.get(args.path);
          if (!file) return { errors: [{ text: `File tidak ditemukan: ${args.path}` }] };
          const ext = args.path.split(".").pop()?.toLowerCase();
          const loader = ext === "tsx" ? "tsx" : ext === "ts" ? "ts" : ext === "jsx" ? "jsx" : ext === "css" ? "css" : "js";
          return { contents: await file.blob.text(), loader, resolveDir: args.path.split("/").slice(0, -1).join("/") };
        });
      }
    }]
  });
  const js = result.outputFiles.find((file) => file.path.endsWith(".js"))?.text ?? "";
  const css = result.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "";
  return { code: js, css, warnings: result.warnings.map((warning) => warning.text) };
}
