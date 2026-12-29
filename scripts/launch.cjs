const { spawnSync } = require("node:child_process");
const path = require("node:path");
process.chdir(path.join(__dirname, ".."));
if (process.env.MORPH_USE_COMPOSE_RELAY === "1") {
  const config = require("node:fs").readFileSync("compose.yaml", "utf8");
  const url = config.match(/\$\{MORPH_RELAY_URL:-(https:\/\/functions\.yandexcloud\.net\/[\w-]+)\}/);
  const invite = config.match(/\$\{MORPH_INVITE:-([\w-]+)\}/);
  if (!url || !invite) {
    console.error("Missing Yandex Cloud settings in compose.yaml");
    process.exit(1);
  }
  process.env.MORPH_RELAY_URL = url[1];
  process.env.MORPH_INVITE = invite[1];
}
const runtime =
  process.platform === "win32" && process.arch === "x64"
    ? path.resolve("node_modules/node-win-x64/bin/node.exe")
    : process.execPath;
const args =
  process.argv[2] === "test"
    ? ["--test", "dist/tests.mjs"]
    : ["dist/server.mjs"];
const r = spawnSync(runtime, ["--use-system-ca", ...args], {
  stdio: "inherit",
});
if (r.error) console.error(r.error.message);
process.exitCode = r.status ?? 1;
