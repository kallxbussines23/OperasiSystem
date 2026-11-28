import { initialize, transform } from "esbuild-wasm";
import wasmURL from "esbuild-wasm/esbuild.wasm?url";

let initialization: Promise<void> | undefined;
export type NappSourceKind = "js" | "jsx" | "ts" | "tsx";
export interface CompiledNappSource { code: string; warnings: string[]; loader: NappSourceKind; }

function loaderForPath(path: string): NappSourceKind {
  const extension = path.split(".").pop()?.toLowerCase();
  if (extension === "jsx") return "jsx";
  if (extension === "ts") return "ts";
  if (extension === "tsx") return "tsx";
  if (extension === "js" || extension === "mjs") return "js";
  throw new Error(`Unsupported source file type: ${path}`);
}

export async function initializeNappCompiler(): Promise<void> {
  initialization ??= initialize({ wasmURL, worker: false }).catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  await initialization;
}

export async function compileNappSource(path: string, source: string): Promise<CompiledNappSource> {
  const loader = loaderForPath(path);
  if (/^\s*(?:import\s|export\s)/m.test(source)) {
    throw new Error(`${path}: import/export module belum didukung. Gunakan satu scope NAPP tanpa dependency eksternal.`);
  }
  await initializeNappCompiler();
  const result = await transform(source, {
    loader, target: "es2022", format: "iife",
    jsx: "transform", jsxFactory: "NexOS.createElement",
    jsxFragment: "NexOS.Fragment",
    sourcemap: "inline", legalComments: "none"
  });
  return { code: result.code, warnings: result.warnings.map((warning) => warning.text), loader };
}
