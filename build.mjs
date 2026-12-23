// Bundles the TypeScript into dist/ and copies the static files.
// Load dist/ in chrome://extensions with "Load unpacked".
import * as esbuild from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

const watch = process.argv.includes("--watch");

await rm("dist", { recursive: true, force: true });
await mkdir("dist");

const staticFiles = [
  ["manifest.json", "dist/manifest.json"],
  ["src/popup/popup.html", "dist/popup.html"],
  ["src/popup/popup.css", "dist/popup.css"],
];
for (const [from, to] of staticFiles) await cp(from, to);

const ctx = await esbuild.context({
  entryPoints: {
    content: "src/content/index.ts",
    popup: "src/popup/popup.ts",
  },
  bundle: true,
  outdir: "dist",
  format: "iife",
  target: "chrome120",
  sourcemap: watch ? "inline" : false,
  logLevel: "info",
});

if (watch) {
  await ctx.watch();
  console.log("Watching for changes (static files are copied only at startup)...");
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
