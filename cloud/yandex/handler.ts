import { randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { settings, giga, prompt, retryHint, jsonSchema } from "../../server/giga";
import { analysisPrompt, schema } from "../../server/analysis";
import { yandexFetch } from "./transport";

function response(statusCode: number, body: unknown) {
  return { statusCode, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) };
}
// Reserve one of at most 100 durable daily slots using conditional S3 writes.
// Any storage failure denies the request before contacting GigaChat.
async function reserve(token: string | undefined) {
  const { S3_BUCKET: bucket } = process.env;
  if (!bucket || !token || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw Error("storage");
  const host = "storage.yandexcloud.net";
  const day = new Date().toISOString().slice(0, 10);
  const start = randomInt(100);
  for (let attempt = 0; attempt < 12; attempt++) {
    const i = (start + attempt) % 100;
    const path = "/" + bucket + "/quota/" + day + "/" + i;
    const headers = { authorization: "Bearer " + token, "if-none-match": "*" };
    const r = await fetch("https://" + host + path, { method: "PUT", headers, body: "", redirect: "error", signal: AbortSignal.timeout(4000) });
    if (r.ok) return true;
    if (r.status !== 412 && r.status !== 409) throw Error("storage");
  }
  return false;
}
export async function handler(event: any, context: any) {
  const invite = process.env.MORPH_INVITE || "";
  const expires = Date.parse(process.env.MORPH_EXPIRES || "");
  const auth = String(Object.entries(event.headers || {}).find(([k]) => k.toLowerCase() === "x-morph-invite")?.[1] || "");
  const expected = Buffer.from(invite), got = Buffer.from(auth);
  if (!/^[-_a-zA-Z0-9]{32,128}$/.test(invite) || !Number.isFinite(expires) || Date.now() >= expires ||
      got.length !== expected.length || !timingSafeEqual(got, expected)) return response(403, {error:"denied"});
  if (process.env.MORPH_ENABLED !== "1" || !process.env.GIGACHAT_CREDENTIALS) return response(503, {error:"disabled"});
  try {
    if (event.httpMethod !== "POST") return response(405, {error:"method"});
    const task = event.queryStringParameters?.task || String(event.path || "").split("/").filter(Boolean).at(-1);
    if (!["check","analysis","parse","retry"].includes(task)) return response(404, {error:"task"});
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : String(event.body || "");
    if (Buffer.byteLength(raw) > 64000) return response(413, {error:"size"});
    const { input } = z.object({input:z.string().max(task === "analysis" ? 4000 : 18000)}).strict().parse(JSON.parse(raw));
    if (task !== "check") {
      const data = JSON.parse(input);
      if (task === "analysis") z.record(z.string().regex(/^f[0-4]$/),z.object({text:z.string(),basis:z.string()})).parse(data.facts);
      else z.array(z.object({id:z.number().int(),text:z.string()})).min(1).max(40).parse(data.fragments);
    }
    const config = settings("/nonexistent-morph-config");
    if (config.relay || !config.key) return response(503, {error:"configuration"});
    if (!await reserve(context?.token?.access_token)) return response(429, {error:"limit"});
    const ai = giga("/nonexistent-morph-config", yandexFetch);
    if (task === "check") return response(200, await ai.check());
    const analysis = task === "analysis";
    const answer = await ai.analyze({...config,limits:{...config.limits,tokens:analysis ? Math.min(config.limits.tokens,1200) : 5200}},
      analysis ? analysisPrompt : prompt + (task === "retry" ? retryHint : ""), input,
      analysis ? schema : jsonSchema, Date.now()+38000, () => {});
    return response(200, {choices:[{message:{content:z.string().parse(answer.choices[0].message.content)}}]});
  } catch {
    return response(502, {error:"request_failed"});
  }
}
