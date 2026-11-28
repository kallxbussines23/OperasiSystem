import { build, initialize } from "esbuild-wasm";
import wasmURL from "esbuild-wasm/esbuild.wasm?url";
import type { NappFile } from "./types";

let initialization: Promise<void> | undefined;
export interface CompiledNappSource { code: string; css: string; warnings: string[]; }
export async function initializeNappCompiler(): Promise<void> {
  initialization ??= initialize({ wasmURL, worker: false }).catch((error: unknown) => { initialization = undefined; throw error; });
  await initialization;
}
const EXTENSIONS = [".tsx",".ts",".jsx",".js",".mjs",".css"];
function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g,"/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) throw new Error("Import keluar dari folder app tidak diizinkan."); parts.pop(); }
    else parts.push(part);
  }
  return parts.join("/");
}
function resolvePackagePath(request: string, importer: string, files: Map<string,NappFile>): string {
  // Package files are normalized without the optional leading "app/" folder.
  // esbuild reports the virtual entry importer as "app/nexos-entry.ts", so
  // normalize that importer too before resolving relative package imports.
  const normalizedImporter = importer.startsWith("app/") ? importer.slice(4) : importer;
  const base = normalize(request.startsWith(".") ? normalizedImporter.split("/").slice(0,-1).concat(request).join("/") : request);
  const match = [base,...EXTENSIONS.map(ext=>base+ext),...EXTENSIONS.map(ext=>base+"/index"+ext)].find(path=>files.has(path));
  if (!match) throw new Error(`Modul "${request}" tidak ditemukan di paket NAPP (dari ${importer}).`);
  return match;
}
export async function bundleNappSources(filesInput: NappFile[], entryPaths: string[]): Promise<CompiledNappSource> {
  await initializeNappCompiler();
  const files = new Map(filesInput.map(file=>[normalize(file.path.replace(/^app\//,"")),file]));
  const virtual = new Map<string,string>([
    ["nexos:react",`const React=window.__NEXOS_REACT__; export default React; export const createElement=React.createElement, Fragment=React.Fragment, Component=React.Component, PureComponent=React.PureComponent, memo=React.memo, forwardRef=React.forwardRef, lazy=React.lazy, Suspense=React.Suspense, StrictMode=React.StrictMode, createContext=React.createContext, useState=React.useState, useEffect=React.useEffect, useLayoutEffect=React.useLayoutEffect, useMemo=React.useMemo, useCallback=React.useCallback, useRef=React.useRef, useReducer=React.useReducer, useContext=React.useContext, useId=React.useId, useImperativeHandle=React.useImperativeHandle, useTransition=React.useTransition, useDeferredValue=React.useDeferredValue, useSyncExternalStore=React.useSyncExternalStore, startTransition=React.startTransition;`],
    ["nexos:react-dom",`const ReactDOM=window.__NEXOS_REACT_DOM_CLIENT__; export default ReactDOM; export const createRoot=ReactDOM.createRoot, hydrateRoot=ReactDOM.hydrateRoot;`],
    ["nexos:jsx",`const React=window.__NEXOS_REACT__; export const Fragment=React.Fragment; export const jsx=(type,props,key)=>React.createElement(type,{...props,key}); export const jsxs=jsx, jsxDEV=jsx;`]
  ]);
  const entryImports=entryPaths.map(path=>`import "./${normalize(path)}";`).join("\n");
  const result=await build({
    stdin:{contents:entryImports,resolveDir:"app",sourcefile:"nexos-entry.ts",loader:"ts"},
    bundle:true,write:false,format:"iife",platform:"browser",target:"es2022",jsx:"automatic",jsxImportSource:"react",
    loader:{".png":"dataurl",".jpg":"dataurl",".jpeg":"dataurl",".gif":"dataurl",".webp":"dataurl",".svg":"dataurl",".woff":"dataurl",".woff2":"dataurl",".ttf":"dataurl",".mp3":"dataurl",".mp4":"dataurl",".webm":"dataurl",".ogg":"dataurl"},
    plugins:[{name:"napp-virtual-files",setup(plugin){
      plugin.onResolve({filter:/.*/},args=>{
        if (["react","react-dom","react-dom/client","react/jsx-runtime","react/jsx-dev-runtime"].includes(args.path)) {
          const key=args.path==="react"?"nexos:react":args.path.startsWith("react-dom")?"nexos:react-dom":"nexos:jsx";
          return {path:key,namespace:"napp-virtual"};
        }
        if (!args.path.startsWith(".")&&!args.path.startsWith("/")) return {errors:[{text:`Dependency "${args.path}" belum tersedia di runtime. Simpan library sebagai file lokal di paket NAPP.`}]};
        try{return {path:resolvePackagePath(args.path,args.importer||"nexos-entry.ts",files),namespace:"napp-files"};}
        catch(error){return {errors:[{text:error instanceof Error?error.message:"Import tidak valid."}]};}
      });
      plugin.onLoad({filter:/.*/,namespace:"napp-virtual"},args=>({contents:virtual.get(args.path)??"",loader:"js"}));
      plugin.onLoad({filter:/.*/,namespace:"napp-files"},async args=>{
        const file=files.get(args.path); if(!file)return {errors:[{text:`File tidak ditemukan: ${args.path}`}]};
        const ext=args.path.split(".").pop()?.toLowerCase();
        const loaders:Record<string,"tsx"|"ts"|"jsx"|"css"|"dataurl"|"js">={tsx:"tsx",ts:"ts",jsx:"jsx",css:"css",png:"dataurl",jpg:"dataurl",jpeg:"dataurl",gif:"dataurl",webp:"dataurl",svg:"dataurl",woff:"dataurl",woff2:"dataurl",ttf:"dataurl",mp3:"dataurl",mp4:"dataurl",webm:"dataurl",ogg:"dataurl"};
        return {contents:loaders[ext??""]==="dataurl"?new Uint8Array(await file.blob.arrayBuffer()):await file.blob.text(),loader:loaders[ext??""]??"js",resolveDir:args.path.split("/").slice(0,-1).join("/")};
      });
    }}]
  });
  return {code:result.outputFiles.find(file=>file.path.endsWith(".js"))?.text??"",css:result.outputFiles.find(file=>file.path.endsWith(".css"))?.text??"",warnings:result.warnings.map(warning=>warning.text)};
}
