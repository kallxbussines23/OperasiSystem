import { mkdir } from "node:fs/promises";
import { build } from "esbuild";
await mkdir("public", { recursive: true });
await build({ entryPoints:["src/napp/vendor-entry.ts"], outfile:"public/napp-vendor.js", bundle:true, minify:true, format:"iife", platform:"browser", target:"es2022", legalComments:"none" });
