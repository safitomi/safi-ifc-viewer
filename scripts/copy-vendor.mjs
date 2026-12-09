// Copies the web-ifc WASM and the fragments worker into public/vendor so the
// app never loads code from a CDN at runtime. Runs before dev and build.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const modules = join(root, "node_modules");
const out = join(root, "public", "vendor");
mkdirSync(out, { recursive: true });

copyFileSync(join(modules, "web-ifc", "web-ifc.wasm"), join(out, "web-ifc.wasm"));
copyFileSync(
  join(modules, "@thatopen", "fragments", "dist", "Worker", "worker.mjs"),
  join(out, "fragments-worker.mjs"),
);

console.log("vendor files copied to public/vendor");
