import { chmod, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { build } from "esbuild";

// Bundle the browser side only. A saved report never looks for a network,
// companion files, a browser extension, or a local server.
const require = createRequire(import.meta.url);
const encoder = dirname(require.resolve("gifenc/package.json"));
const license = await readFile(join(encoder, "LICENSE.md"), "utf8");
await build({
  entryPoints: ["src/view.ts"],
  outfile: "dist/view.js",
  platform: "browser",
  bundle: true,
  format: "iife",
  target: "es2022",
  minify: true,
  charset: "utf8",
  banner: { js: `/* gifenc\n${license.trim()}\n*/` },
});
await chmod("dist/cli.js", 0o755);
