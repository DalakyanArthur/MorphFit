import type { AnalysisState } from "../src/analysisTypes";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Saved } from "../src/domain";
import type { Period } from "../src/progress";
import { context, maxAnalysisFacts, type Fact } from "./analysisContext";
import { settings, RemoteError, type giga } from "./giga";

export const relayFacts = z.record(
  z.string().regex(/^f[0-9]+$/).refine(key => Number(key.slice(1)) < maxAnalysisFacts && key === "f" + Number(key.slice(1))),
  z.object({ text: z.string(), basis: z.string() }),
);
export const analysisPrompt = readFileSync("prompts/progress.txt", "utf8").trim();
const hash = (x: string) => createHash("sha256").update(x).digest("hex");
const shape = z
  .object({
    insights: z.array(
      z
        .object({
          title: z.string(),
          explanation: z.string(),
          recommendation: z.string(),
          refs: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict();
export const schema = z.toJSONSchema(shape, { target: "draft-7" });
delete schema.$schema;
const version = hash("model-only-v4" + analysisPrompt + JSON.stringify(schema));
// The server keeps the original measurements for the evidence panel.
function presentation(f: Fact, title: string) {
  const prefix = f.heading + ": ";
  const body = f.heading && title.includes(f.heading) && f.text.startsWith(prefix) ? f.text.slice(prefix.length) : f.text;
  return { title, finding: body[0].toUpperCase() + body.slice(1) };
}
const responseRows = z.object({ insights: z.array(z.unknown()).max(12) });
// Older relays return only the explanation. Keep their verified cards usable.
const replyCard = shape.shape.insights.element.strip().extend({
  recommendation: z.string().catch(""),
});
function validTip(value: string, explanation: string) {
  const tip = value.trim();
  return tip.length >= 10 && tip.length <= 220 && tip !== explanation &&
    !/\d|https?:|диагноз|перетрен|травм|заболеван|гарантир|до отказа/i.test(tip)
    ? tip : "";
}
function quantities(text: string) {
  return Array.from(text.matchAll(/[−-]?\d+(?:[.,]\d+)?(?:\s*%)?/g),
    m => m[0].replace(",", ".").replace("−", "-").replace(/\s/g, ""));
}
function grounded(text: string, fact: Fact) {
  const source = quantities(fact.text);
  let start = 0;
  for (const value of quantities(text)) {
    const index = source.indexOf(value, start);
    if (index < 0) return false;
    start = index + 1;
  }
  return true;
}
function modelCards(rows: unknown[], facts: Record<string, Fact>) {
  const seen = new Set<string>();
  const accepted = [];
  for (const raw of rows) {
    const row = replyCard.safeParse(raw);
    if (!row.success) continue;
    // GigaChat sometimes capitalizes fact IDs. Canonicalize before lookup and deduplication.
    const refs = [...new Set(row.data.refs.map(id => id.trim().toLowerCase()))];
    if (
      !refs.length ||
      refs.length > 1 ||
      refs.some((id) => !Object.hasOwn(facts, id) || seen.has(id))
    )
      continue;
    const title = row.data.title.trim(),
      explanation = row.data.explanation.trim();
    const text = title + " " + explanation;
    const keys = [title, explanation].map((s) =>
      s.toLowerCase().replace(/[^а-яёa-z]/g, ""),
    );
    if (
      !title ||
      title.length > 80 ||
      explanation.length < 12 ||
      explanation.length > 250 ||
      keys.some((k) => !k) || seen.has(keys[1]) ||
      /\d/.test(title) || !grounded(explanation, facts[refs[0]]) ||
      /https?:|диагноз|перетрен|травм|заболеван|рекомендую|сравни[ т]|благодаря|вызва|привело|из-за|обусловлен|причин|гарантир|обеспечива|улучшай|молодец/i.test(
        text,
      )
    )
      continue;
    const selected = refs.map((id) => facts[id]);
    const primary = selected[0];
    const confidence = selected.every((f) => f.confidence === "высокая")
      ? "высокая"
      : "умеренная";
    accepted.push({
      title,
      finding: primary.text,
      explanation,
      recommendation: validTip(row.data.recommendation, explanation),
      refs,
      category: primary.category,
      type: selected.some((f) => f.signal === "связь")
        ? "связь"
        : primary.signal,
      confidence,
      evidence: selected.map((f) => f.basis),
    });
    [...refs, ...keys].forEach((k) => seen.add(k));
    if (accepted.length === 5) break;
  }
  return accepted;
}
function localCards(facts: Record<string, Fact>): AnalysisState["localCards"] {
  return Object.entries(facts).slice(0, 4).map(([id, f]) => ({
      ...presentation(f, f.heading || f.category),
      explanation: "",
      recommendation: "",
      refs: [id],
      category: f.category,
      type: f.signal,
      confidence: f.confidence,
      evidence: [f.basis],
  }));
}
export function validate(data: unknown, facts: Record<string, Fact>) {
  const cards = modelCards(responseRows.parse(data).insights, facts);
  if (!cards.length) throw Error("evidence");
  return cards;
}
export function analysis(
  db: DatabaseSync,
  root: string,
  ai: Pick<ReturnType<typeof giga>, "analyze">,
  read: (uid: string) => Saved[],
  otherGenerations: (day: string) => number = () => 0,
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS diary_owner (id INTEGER PRIMARY KEY CHECK(id=1), uid TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS progress_analysis (
      key TEXT PRIMARY KEY, uid TEXT, period TEXT, start TEXT, end TEXT, digest TEXT,
      created TEXT, version TEXT, model TEXT, result TEXT, usage TEXT);
    CREATE INDEX IF NOT EXISTS recent_analysis ON progress_analysis(uid,period,created);
    CREATE TABLE IF NOT EXISTS analysis_events (
      uid TEXT, day TEXT, model TEXT, status TEXT, calls INTEGER DEFAULT 0,
      retries INTEGER DEFAULT 0, elapsed_ms INTEGER, usage TEXT);
    CREATE INDEX IF NOT EXISTS daily_ai ON analysis_events(day,uid);
    CREATE TABLE IF NOT EXISTS analysis_hits (
      uid TEXT, day TEXT, model TEXT, hits INTEGER, PRIMARY KEY(uid,day,model));
  `);
  db.prepare("INSERT OR IGNORE INTO diary_owner VALUES(1,?)").run(randomUUID());
  const owner = String(db.prepare("SELECT uid FROM diary_owner").get()!.uid);
  const active = new Map<string, Promise<AnalysisState>>();
  const inflight = new Set<string>();
  async function run(
    period: Period,
    end: string,
    generate: boolean,
    uid = owner,
  ): Promise<AnalysisState> {
    const started = Date.now(),
      day = new Date().toISOString().slice(0, 10);
    const config = settings(root),
      { model, limits } = config;
    const { input, enough, days, count } = context(
      read(uid),
      period,
      end,
      limits.exercises,
      limits.chars,
    );
    const text = JSON.stringify(input),
      digest = hash(text);
    const key = hash(
      JSON.stringify([uid, period, input.start, end, digest, version, model]),
    );
    const hit = db
      .prepare("SELECT * FROM progress_analysis WHERE key=? AND uid=?")
      .get(key, uid);
    const row =
      hit ??
      db
        .prepare(
          "SELECT * FROM progress_analysis WHERE uid=? AND period=? AND version=? ORDER BY created DESC LIMIT 1",
        )
        .get(uid, period, version);
    const result = row
      ? {
          created: String(row.created),
          start: String(row.start),
          end: String(row.end),
          insights: JSON.parse(String(row.result)),
        }
      : null;
    const base = {
      result,
      stale: !!row && !hit,
      days,
      count,
      enough,
      configured: config.configured,
    };
    const log = (status: string) =>
      db
        .prepare(
          "INSERT INTO analysis_events(uid,day,model,status,elapsed_ms) VALUES(?,?,?,?,?)",
        )
        .run(uid, day, model, status, Date.now() - started).lastInsertRowid;
    if (hit) {
      db.prepare(
        "INSERT INTO analysis_hits VALUES(?,?,?,1) ON CONFLICT(uid,day,model) DO UPDATE SET hits=hits+1",
      ).run(uid, day, model);
      if (generate) log("cache");
      return base;
    }
    if (!enough || !config.configured) return base;
    if (active.has(key))
      return generate ? active.get(key)! : { ...base, running: true };
    if (!generate) return base;
    if (inflight.has(uid))
      return {
        ...base,
        error: "Другой анализ ещё выполняется. Попробуй позже.",
      };
    if (text.length > limits.chars || !limits.tokens)
      return { ...base, error: "Превышен лимит размера анализа." };
    // One synchronous reservation per generation, including failed attempts.
    const reservation = db
      .prepare(
        `INSERT INTO analysis_events(uid,day,model,status)
      SELECT ?,?,?,'started' WHERE
      (SELECT count(*) FROM analysis_events WHERE day=? AND uid=? AND status!='cache') < ?
      AND (SELECT count(*) FROM analysis_events WHERE day=? AND status!='cache') < ?`,
      )
      .run(
        uid,
        day,
        model,
        day,
        uid,
        limits.daily,
        day,
        limits.total - otherGenerations(day),
      );
    if (!reservation.changes) return { ...base, limited: true };
    const id = reservation.lastInsertRowid;
    inflight.add(uid);
    const job = Promise.resolve().then(async () => {
      let calls = 0,
        retries = 0,
        status = "error",
        usage: string | null = null;
      try {
        const deadline = started + 45000;
        const constrained = z.toJSONSchema(
          z
            .object({
              insights: z.array(
                shape.shape.insights.element.extend({
                  refs: z.array(z.enum(Object.keys(input.facts))),
                }),
              ),
            })
            .strict(),
          { target: "draft-7" },
        );
        delete constrained.$schema;
        const candidates: unknown[] = [];
        const ask = async () => {
          const answer = await ai.analyze(
            config,
            analysisPrompt,
            text,
            constrained,
            deadline,
            () => calls++,
          );
          const tokens = z
            .object({
              prompt_tokens: z.int().nonnegative().optional(),
              completion_tokens: z.int().nonnegative().optional(),
              total_tokens: z.int().nonnegative().optional(),
            })
            .safeParse(answer.usage);
          if (tokens.success) {
            const totals = usage ? JSON.parse(usage) : {};
            for (const [k, v] of Object.entries(tokens.data))
              if (v !== undefined) totals[k] = (totals[k] ?? 0) + v;
            usage = JSON.stringify(totals);
          }
          status = "format";
          const parsed = responseRows.parse(JSON.parse(
              answer.choices[0].message.content
                .trim()
                .replace(/^```(?:json)?\s*|\s*```$/gi, ""),
            ));
          candidates.push(...parsed.insights);
          const cards = modelCards(candidates, input.facts);
          if (!cards.length) throw Error("evidence");
          return cards;
        };
        let insights;
        try {
          insights = await ask();
        } catch (e) {
          const transient =
            e instanceof RemoteError && [502, 503, 504].includes(e.status);
          const wait = transient ? Math.max(e.wait, 500) : 0;
          if (
            !limits.retries ||
            (!transient && status !== "format") ||
            Date.now() + wait + 2000 >= deadline
          )
            throw e;
          retries++;
          if (wait) await new Promise((done) => setTimeout(done, wait));
          status = "error";
          insights = await ask();
        }
        if (!retries && limits.retries && Date.now() + 2000 < deadline &&
            insights.length < Math.min(4, Object.keys(input.facts).length)) {
          retries++;
          try {
            insights = await ask();
          } catch {
            // A failed supplement must not discard the first verified cards.
          }
        }
        status = "storage";
        const created = new Date().toISOString();
        db.prepare(
          "INSERT OR IGNORE INTO progress_analysis VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          key,
          uid,
          period,
          input.start,
          end,
          digest,
          created,
          version,
          model,
          JSON.stringify(insights),
          usage,
        );
        status = "ready";
        const latest = context(
          read(uid),
          period,
          end,
          limits.exercises,
          limits.chars,
        );
        return {
          ...base,
          days: latest.days,
          count: latest.count,
          enough: latest.enough,
          stale: hash(JSON.stringify(latest.input)) !== digest,
          result: { created, start: input.start, end, insights },
        };
      } catch (e) {
        if (status === "format") {
          if (
            e instanceof Error &&
            ["structure", "numbers", "count", "duplicate", "evidence"].includes(
              e.message,
            )
          )
            status = "format_" + e.message;
          return {
            ...base,
            error:
              base.result ? "Не удалось проверить новый ответ GigaChat. Сохранён прошлый анализ." :
              "Не удалось проверить ответ GigaChat. Показываем расчёты дневника.",
            localCards: localCards(input.facts),
          };
        }
        if (status === "storage")
          return {
            ...base,
            error: "Не удалось сохранить анализ на устройстве.",
          };
        if (e instanceof RemoteError) status = "http_" + e.status;
        if (e instanceof RemoteError && e.status === 401)
          return {
            ...base,
            error: "Проверь подключение GigaChat в настройках.",
          };
        if (e instanceof RemoteError && e.status === 429)
          return { ...base, limited: true, external: true };
        return {
          ...base,
          error: "Не удалось подготовить анализ. Попробуй позже.",
        };
      } finally {
        inflight.delete(uid);
        active.delete(key);
        db.prepare(
          "UPDATE analysis_events SET calls=?,retries=?,status=?,elapsed_ms=?,usage=? WHERE rowid=?",
        ).run(calls, retries, status, Date.now() - started, usage, id);
      }
    });
    active.set(key, job);
    return job;
  }
  return run;
}
