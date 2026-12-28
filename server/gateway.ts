import Fastify from "fastify";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { giga, settings, prompt, retryHint, jsonSchema } from "./giga";
import { analysisPrompt, schema } from "./analysis";

export function gateway(
  db: DatabaseSync,
  invite: string,
  expires: number,
  config: ReturnType<typeof settings>,
  ai: Pick<ReturnType<typeof giga>, "check" | "analyze">,
) {
  if (
    !config.key ||
    config.relay ||
    !Number.isFinite(expires) ||
    !/^[-_a-zA-Z0-9]{32,128}$/.test(invite)
  )
    throw Error("Invalid relay configuration");
  const auth = Buffer.from("Bearer " + invite);
  db.exec(
    "CREATE TABLE IF NOT EXISTS budget(day TEXT PRIMARY KEY, calls INTEGER NOT NULL)",
  );
  const reserve = db.prepare(
    "INSERT INTO budget VALUES (?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls<30",
  );
  const app = Fastify({ logger: false, bodyLimit: 64000 });
  let busy = false;
  app.setErrorHandler((_e, _r, reply) =>
    reply.code(400).send({ error: "invalid" }),
  );
  app.addHook("onRequest", async (req, reply) => {
    const got = Buffer.from(req.headers.authorization || "");
    if (
      Date.now() >= expires ||
      got.length !== auth.length ||
      !timingSafeEqual(got, auth)
    )
      return reply.code(403).send({ error: "denied" });
  });
  app.post("/v1/:task", async (req, reply) => {
    const task = z
      .enum(["check", "analysis", "parse", "retry"])
      .parse((req.params as any).task);
    const analysis = task === "analysis";
    const { input } = z
      .object({ input: z.string().max(analysis ? 4000 : 18000) })
      .strict()
      .parse(req.body);
    if (task !== "check") {
      const data = JSON.parse(input);
      if (analysis)
        z.record(
          z.string().regex(/^f[0-4]$/),
          z.object({ text: z.string(), basis: z.string() }),
        ).parse(data.facts);
      else
        z.array(z.object({ id: z.number().int(), text: z.string() }))
          .min(1)
          .max(40)
          .parse(data.fragments);
    }
    if (busy || !reserve.run(new Date().toISOString().slice(0, 10)).changes)
      return reply.code(429).send({ error: "limit" });
    busy = true;
    try {
      if (task === "check") return await ai.check();
      const answer = await ai.analyze(
        {
          ...config,
          limits: {
            ...config.limits,
            tokens: analysis ? Math.min(config.limits.tokens, 1200) : 5200,
          },
        },
        analysis
          ? analysisPrompt
          : prompt + (task === "retry" ? retryHint : ""),
        input,
        analysis ? schema : jsonSchema,
        Date.now() + 38000,
        () => {},
      );
      const content = z.string().parse(answer.choices[0].message.content);
      return { choices: [{ message: { content } }] };
    } catch {
      return reply.code(502).send({ error: "provider" });
    } finally {
      busy = false;
    }
  });
  return app;
}
