import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { settings, giga } from "./giga";
import { gateway } from "./gateway";
const root = "/run/relay";
const env = parseEnv(readFileSync(root + "/.env", "utf8"));
const app = gateway(
  new DatabaseSync("/data/quota.sqlite"),
  env.MORPH_INVITE || "",
  Date.parse(env.MORPH_EXPIRES || ""),
  settings(root),
  giga(root),
);
await app.listen({ host: "0.0.0.0", port: 4320 });
