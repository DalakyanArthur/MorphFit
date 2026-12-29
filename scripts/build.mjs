import { build, stop } from "esbuild";
import { cp, mkdir } from "node:fs/promises";
await mkdir("dist/web", { recursive: true });
await cp("public", "dist/web", { recursive: true });
await build({
  entryPoints: ["src/app.tsx"],
  bundle: true,
  external: ["/FeatureMono-Regular.ttf", "/HelveticaNeue-*.otf", "/finger.svg", "/finger-down.svg"],
  minify: true,
  jsx: "automatic",
  outfile: "dist/web/app.js",
});
await build({
  entryPoints: ["src/lab.tsx"],
  bundle: true,
  minify: true,
  jsx: "automatic",
  outfile: "dist/web/lab.js",
});
for (const [file, out] of [
  ["server/relay.ts","relay"],
  ["server/main.ts", "server"],
  ["tests/main.ts", "tests"],
])
  await build({
    entryPoints: [file],
    bundle: true,
    packages: "external",
    format: "esm",
    platform: "node",
    target: "node24",
    outfile: "dist/" + out + ".mjs",
  });
await stop();
