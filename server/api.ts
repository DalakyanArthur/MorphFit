import { seedDemo } from "./demo";
import Fastify from "fastify";
import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { z } from "zod";
import {
  audioSeconds,
  workoutSchema,
  finishedWorkoutFor,
  forHistory,
  workoutProblem,
  stats,
  type Workout,
  tidySpeech,
} from "../src/domain";
import { settings, giga } from "./giga";
import { identities } from "./identity";
import { analysis } from "./analysis";
import { periods } from "../src/progress";
import { today } from "../src/domain";

// Use the server clock in the browser's local offset, including near midnight.
function diaryDay(req: import("fastify").FastifyRequest) {
  const raw = req.headers["x-morph-offset"];
  if (typeof raw !== "string" || !/^-?\d{1,3}$/.test(raw)) return today();
  const offset = Number(raw);
  if (offset < -840 || offset > 720) return today();
  return new Date(Date.now() - offset * 60000).toISOString().slice(0, 10);
}

function speech(root: string) {
  const python =
    process.env.MORPH_PYTHON ||
    join(
      process.env.LOCALAPPDATA || homedir(),
      "Programs/Python/Python313/python.exe",
    );
  const ready =
    existsSync(python) &&
    [
      "v4-runtime/onnx_asr",
      "v4-runtime/onnxruntime",
      "v4/config.json",
      "v4/v4_rnnt_encoder.int8.onnx",
      "v4/v4_rnnt_e2e_vocab.txt",
      "v4/v4_rnnt_e2e_decoder.int8.onnx",
      "v4/v4_rnnt_e2e_joint.int8.onnx",
    ].every((file) => existsSync(resolve(".local-gigaam", file)));
  let busy = false;
  return {
    ready,
    async transcribe(pcm: Buffer) {
      if (busy) throw Error("busy");
      if (!ready) throw Error("unavailable");
      if (pcm.length % 2 || pcm.length < 8000) throw Error("short");
      busy = true;
      try {
        return await new Promise<string>((ok, fail) => {
          const child = spawn(python, ["-I", "scripts/voice.py"], {
            windowsHide: true,
            timeout: 180000,
            env: {
              MORPH_HOME: root,
              SystemRoot: process.env.SystemRoot,
              PATH: process.env.PATH,
              TEMP: process.env.TEMP,
              LOCALAPPDATA: process.env.LOCALAPPDATA,
            },
          });
          let content = "";
          child.stdout.setEncoding("utf8").on("data", (x) => {
            content += x;
          });
          child.stderr.resume();
          child.stdin.on("error", () => {});
          child.on("error", fail);
          child.on("close", (code) =>
            code === 0
              ? ok(content.trim())
              : fail(Error(child.killed ? "timeout" : "voice")),
          );
          child.stdin.end(pcm);
        });
      } finally {
        busy = false;
      }
    },
  };
}

export function createApp(root: string, port = 4318) {
  mkdirSync(root, { recursive: true });
  function openDiary(file: string) {
    const db = new DatabaseSync(join(root, file));
    db.exec(
      "PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS workouts (id TEXT PRIMARY KEY, day TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)));",
    );
    return db;
  }
  const personal = openDiary("workouts.sqlite");
  const demo = openDiary("demo.sqlite");
  const ai = giga(root),
    voice = speech(root);
  const app = Fastify({ logger: false, bodyLimit: 512000 });
  const hosts = ["127.0.0.1:" + port, "localhost:" + port];
  app.addHook("onClose", async () => {
    personal.close();
    demo.close();
  });
  app.addHook("onRequest", async (req, reply) => {
    reply.headers({
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    });
    const { host, origin } = req.headers;
    if (
      !hosts.includes(host || "") ||
      (origin && origin !== "http://" + host) ||
      (!["GET", "HEAD"].includes(req.method) && req.headers["x-morph"] !== "1")
    )
      return reply.code(403).send({ error: "Только локальный доступ." });
  });
  app.setErrorHandler((err: any, req, reply) => {
    const code = err instanceof z.ZodError ? 422 : err.statusCode || 500;
    reply.code(code).send({
      error:
        code === 422
          ? "Проверь дату, названия, вес и число повторений."
          : code === 413
            ? "Слишком длинная запись."
            : "Запрос не выполнен. Попробуй ещё раз.",
    });
  });
  for (const [file, mime] of Object.entries({
    "index.html": "text/html; charset=utf-8",
    "voice-test.html": "text/html; charset=utf-8",
    "lab.js": "text/javascript",
    "lab.css": "text/css",
    "app.js": "text/javascript",
    "app.css": "text/css",
    "FeatureMono-Regular.ttf": "font/ttf",
    "HelveticaNeue-Thin.otf": "font/otf",
    "HelveticaNeue-Light.otf": "font/otf",
    "HelveticaNeue-Roman.otf": "font/otf",
    "HelveticaNeue-Medium.otf": "font/otf",
    "HelveticaNeue-Bold.otf": "font/otf",
    "morph-fit.svg": "image/svg+xml",
    "finger.svg": "image/svg+xml",
    "finger-down.svg": "image/svg+xml",
    "readme.txt": "text/plain; charset=utf-8",
  })) {
    app.get(file === "index.html" ? "/" : "/" + file, async (req, reply) =>
      reply.type(mime).send(readFileSync(resolve("dist/web", file))),
    );
  }
  for (const [prefix, db, other] of [
    ["", personal, demo],
    ["/demo", demo, personal],
  ] as const) {
    app.register(
      async (app) => {
        if (db === demo) {
          let seeded = false;
          app.addHook("onRequest", async (req) => {
            if (!seeded) {
              seedDemo(db, diaryDay(req));
              seeded = true;
            }
          });
        }
        app.get("/api/status", async () => ({
          configured: settings(root).configured,
          voice: voice.ready,
          engine: "v4",
        }));
        app.post("/api/check", async () => ai.check());
        const identity = identities(db);
        const label = z
          .string()
          .trim()
          .min(2)
          .max(80)
          .regex(/^[а-яёa-z][а-яёa-z .-]*[а-яёa-z]$/i);
        app.get("/api/aliases", async () => identity.list());
        app.post("/api/aliases", async (req, reply) => {
          const data = z
            .object({ label, target: z.string().max(20) })
            .strict()
            .safeParse(req.body);
          if (!data.success)
            return reply
              .code(422)
              .send({ error: "Введи название без веса и повторений." });
          if (!identity.remember(data.data.label, data.data.target))
            return reply
              .code(409)
              .send({
                error: "Это название уже занято или упражнение не найдено.",
              });
          return identity.list();
        });
        app.delete("/api/aliases", async (req) => {
          identity.forget(z.object({ label }).parse(req.body).label);
          return identity.list();
        });
        app.post("/api/parse", async (req) => {
          const { text, voice } = z
            .object({ text: z.string().trim().min(1).max(6000), voice: z.boolean().default(false) })
            .parse(req.body);
          const result = await ai.parse(text, identity.expand, voice);
          return {
            ...result,
            exercises: result.exercises.map((e) =>
              e.name ? { ...e, ...identity.resolve(e.name) } : e,
            ),
          };
        });
        app.addContentTypeParser(
          "application/octet-stream",
          { parseAs: "buffer", bodyLimit: audioSeconds * 32000 },
          (req, b, done) => done(null, b),
        );
        app.post(
          "/api/voice",
          { bodyLimit: audioSeconds * 32000 },
          async (req, reply) => {
            if (!Buffer.isBuffer(req.body))
              return reply.code(400).send({ error: "Нужен звук." });
            z.object({ engine: z.literal("v4").optional() }).parse(req.query);
            try {
              const start = performance.now();
              const text = await voice.transcribe(req.body);
              if (!text)
                return reply.code(422).send({
                  error: "Речь не слышна. Попробуй ещё раз или напиши текст.",
                });
              return {
                text: identity.expand(tidySpeech(text)),
                raw: text,
                engine: "v4",
                ms: Math.round(performance.now() - start),
              };
            } catch (err) {
              const reason = err instanceof Error ? err.message : "";
              if (reason === "timeout")
                return reply.code(504).send({
                  error:
                    "Распознавание заняло слишком много времени. Запиши упражнение отдельно или введи текст.",
                });
              if (reason === "short")
                return reply.code(422).send({
                  error:
                    "Запись слишком короткая. Говори хотя бы секунду и произнеси упражнение.",
                });
              if (reason === "busy")
                return reply.code(429).send({
                  error:
                    "Предыдущая запись ещё обрабатывается. Попробуй чуть позже.",
                });
              if (reason === "unavailable")
                return reply.code(503).send({
                  error:
                    "Голосовой ввод недоступен. Проверь установку модели в настройках или введи текст.",
                });
              return reply.code(503).send({
                error:
                  "Не удалось распознать речь. Повтори запись или напиши текст.",
              });
            }
          },
        );
        const history = () =>
          db
            .prepare(
              "SELECT id,payload FROM workouts ORDER BY day DESC,rowid DESC",
            )
            .all()
            .map((row) => {
              const w = identity.workout(JSON.parse(String(row.payload)));
              return { ...w, id: String(row.id), stats: stats(w) };
            });
        app.get("/api/workouts", async () => history());
        const report = analysis(db, root, ai, history, (day) =>
          Number(
            other
              .prepare(
                "SELECT count(*) n FROM analysis_events WHERE day=? AND status!='cache'",
              )
              .get(day)?.n,
          ),
        );
        const selection = z.object({ period: z.enum(periods) }).strict();
        app.get("/api/analysis", async (req) =>
          report(selection.parse(req.query).period, diaryDay(req), false),
        );
        app.post("/api/analysis", async (req) =>
          report(selection.parse(req.body).period, diaryDay(req), true),
        );
        app.post("/api/workouts", async (req, reply) => {
          const id = z.uuid().parse(req.headers["idempotency-key"]);
          const checked = finishedWorkoutFor(() => diaryDay(req)).safeParse(req.body);
          if (!checked.success) {
            const problem = workoutProblem(checked.error);
            return reply
              .code(422)
              .send({ error: problem.message, title: problem.title });
          }
          const w = identity.workout(forHistory(checked.data), false);
          const payload = JSON.stringify(w);
          const inserted = db
            .prepare(
              "INSERT INTO workouts(id,day,payload) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
            )
            .run(id, w.day, payload).changes;
          if (
            !inserted &&
            !isDeepStrictEqual(
              identity.workout(
                JSON.parse(
                  String(
                    db
                      .prepare("SELECT payload FROM workouts WHERE id=?")
                      .get(id)?.payload,
                  ),
                ),
              ),
              w,
            )
          )
            return reply.code(409).send({
              error:
                "Эта запись уже сохранена с другими данными. Обнови историю.",
            });
          return reply
            .code(inserted ? 201 : 200)
            .send({ ...w, id, stats: stats(w) });
        });
        const changes = workoutSchema
          .pick({ title: true, duration: true, comment: true })
          .partial()
          .strict()
          .refine((fields) => Object.keys(fields).length > 0);
        app.patch("/api/workouts/:id", async (req, reply) => {
          const id = z.object({ id: z.uuid() }).parse(req.params).id;
          const patch = changes.safeParse(req.body);
          if (!patch.success)
            return reply
              .code(422)
              .send({ error: "Проверь название, длительность и заметку." });
          const row = db
            .prepare("SELECT payload FROM workouts WHERE id=?")
            .get(id);
          if (!row)
            return reply
              .code(404)
              .send({ error: "Тренировка удалена. Обнови историю." });
          const w: Workout = {
            ...JSON.parse(String(row.payload)),
            ...patch.data,
          };
          db.prepare("UPDATE workouts SET payload=? WHERE id=?").run(
            JSON.stringify(w),
            id,
          );
          return { ...identity.workout(w), id, stats: stats(w) };
        });
        app.delete("/api/workouts/:id", async (req) => {
          const id = z.object({ id: z.uuid() }).parse(req.params).id;
          db.prepare("DELETE FROM workouts WHERE id=?").run(id);
          return { ok: true };
        });
      },
      { prefix },
    );
  }
  return app;
}
