import { createApp } from "./api";
import { join } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
const root =
  process.env.MORPH_HOME ||
  join(process.env.LOCALAPPDATA || homedir(), "MorphFit");
const port = Number(process.env.MORPH_PORT || 4318);
const app = createApp(root, port);
try {
  console.log("Morph Fit  " + (await app.listen({ host: process.env.MORPH_CONTAINER==="1"?"0.0.0.0":"127.0.0.1", port })));
  if (process.platform === "win32" && process.env.MORPH_OPEN_BROWSER === "1") {
    const url = "http://127.0.0.1:" + port;
    spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
      windowsHide: true, stdio: "ignore",
    }).on("error", () => console.log("Открой " + url)).unref();
  }
} catch {
  console.error(
    "Не удалось запустить Morph Fit. Проверь, свободен ли порт " + port + ".",
  );
  process.exitCode = 1;
}
