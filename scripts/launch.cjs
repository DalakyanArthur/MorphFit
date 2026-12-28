const { spawnSync } = require("node:child_process");
const path = require("node:path");
process.chdir(path.join(__dirname, ".."));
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
