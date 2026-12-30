import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { context } from "../server/analysisContext";
import { analysis, validate, relayFacts } from "../server/analysis";
import { giga } from "../server/giga";
import type { Saved } from "../src/domain";

const end = "2026-03-10";
test("Сохраняем вывод с цифрами и совет модели без подстановки готовых советов", () => {
  const facts = { f0: { ...context(sample(), "Неделя", end).input.facts.f0, text: "Рабочий вес вырос с 35 до 50 кг." } };
  const row = { title: "Тяга блока", explanation: "В тяге рабочий вес вырос с 35 до 50 кг.",
    recommendation: "Попробуй сохранить темп движения при новом весе.", refs: ["F0"] };
  const [card] = validate({ insights: [row] }, facts);
  assert.equal(card.explanation, row.explanation);
  assert.equal(card.recommendation, row.recommendation);
  assert.ok(!validate(reply, facts)[0].recommendation);
  assert.ok(!validate({ insights: [{ ...row, recommendation: "Добавь 15 кг." }] }, facts)[0].recommendation);
  for (const explanation of ["Вес вырос до 80 кг.", "Вес снизился с 50 до 35 кг."])
    assert.throws(() => validate({ insights: [{ ...row, explanation }] }, facts));
});
const sample = (): Saved[] =>
  ["10", "08", "06", "04"].map((day, i) => ({
    id: "private" + day,
    day: "2026-03-" + day,
    title: "Секрет",
    comment: "Секрет",
    exercises: [
      {
        name: "Жим лёжа",
        note: "Секрет",
        sets: [
          { kg: i < 2 ? 60 : 50, reps: 8 },
          { kg: 80, reps: 10, done: false },
        ],
      },
      { name: "Секрет", note: "", sets: [{ kg: null, reps: 5 }] },
    ],
  }));
const reply = {
  insights: [
    {
      title: "Нагрузка и сила выросли вместе",
      explanation:
        "При одинаковом числе повторений удалось работать с большим весом.",
      refs: ["f0"],
    },
  ],
};
function setup(t: TestContext, env = "") {
  const root = mkdtempSync(join(tmpdir(), "mf-ai-"));
  const db = new DatabaseSync(":memory:");
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true });
  });
  const configure = (extra: string) =>
    writeFileSync(
      join(root, ".env"),
      "GIGACHAT_CREDENTIALS=test-only\nANALYSIS_USER_DAILY=5\nANALYSIS_GLOBAL_DAILY=20\n" +
        extra,
    );
  configure(env);
  const items = sample();
  const calls: string[] = [];
  const errors: number[] = [];
  const client = giga(root, async (url, init) => {
    if (String(url).includes("oauth"))
      return Response.json({
        access_token: "test",
        expires_at: Date.now() + 999999,
      });
    const body = JSON.parse(String(init?.body));
    calls.push(body.messages[1].content);
    const code = errors.shift();
    if (code === 201) return Response.json({choices:[{message:{content:JSON.stringify({
      insights:[{...reply.insights[0], refs:["f1"], explanation:"Повторы сохранились при большем весе."}]
    })}}]});
    if (code === 408) throw new DOMException("timeout", "TimeoutError");
    if (code === 200) return Response.json({choices:[{message:{content:'{"insights":[]}'}}]});
    if (code) return new Response("", { status: code });
    return Response.json({
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      choices: [{ message: { content: JSON.stringify(reply) } }],
    });
  });
  const run = analysis(db, root, client, () => items);
  const request = (user = "a", generate = true) =>
    run("Неделя", end, generate, user);
  return { request, db, calls, items, errors, configure, client, root };
}
test("Контекст ограничен агрегатами, пропускает невыполненные подходы и свободный текст", () => {
  const items = sample();
  const { input, days } = context(items, "Неделя", end);
  assert.equal(days, 4);
  assert.match(input.facts.f0.text, /400.*480/);
  assert.doesNotMatch(JSON.stringify(input), /Секрет|private/);
  assert.ok(!context(items, "Неделя", end, 0).input.facts.f0);
  assert.ok(!context([items[0], items[0]], "Неделя", end).enough);
  assert.ok(!context([], "Неделя", end).enough);
});
test("Валидация привязывает вывод к источнику и исключает дубли и придуманные числа", () => {
  const { facts } = context(sample(), "Неделя", end).input;
  assert.equal(
    validate({ insights: [...reply.insights, ...reply.insights] }, facts)
      .length,
    1,
  );
  for (const patch of [
    { refs: ["bad"] },
    { title: "Рост вызван отдыхом" },
    { explanation: "Объём вырос в 20 раз." },
    { refs: [] },
  ]) {
    const bad = structuredClone(reply);
    Object.assign(bad.insights[0], patch);
    assert.throws(() => validate(bad, facts));
  }
  assert.throws(() => validate({ insights: [] }, facts));
});
test("GigaChat: F0–F3 сохраняют четыре объяснения, регистр не обходит проверку ссылок", () => {
  const fact = context(sample(), "Неделя", end).input.facts.f0;
  const facts = Object.fromEntries(Array.from({ length: 4 }, (_, i) => ["f" + i, fact]));
  const insights = ["Первый", "Второй", "Третий", "Четвёртый"].map((title, i) => ({
    title, explanation: title + " вывод по данным дневника.", refs: [" F" + i + " "],
  }));
  const result = validate({ insights: [...insights, {
    title: "Дубликат", explanation: "Повторная ссылка на тот же факт.", refs: ["f0"],
  }] }, facts);
  assert.deepEqual(result.map(c => c.explanation), insights.map(c => c.explanation));
  assert.deepEqual(result.map(c => c.refs), [["f0"], ["f1"], ["f2"], ["f3"]]);
  assert.throws(() => validate({ insights: [{ ...insights[0], refs: ["F99"] }] }, facts));
});
test("Локальная проверка, параллельная генерация, повтор, перезапуск, новый период и изоляция", async (t) => {
  const { request, calls, db, root, client, items, configure } = setup(t);
  assert.equal((await request("a", false)).result, null);
  assert.equal(calls.length, 0);
  const reports = await Promise.all(
    Array.from({ length: 10 }, () => request()),
  );
  assert.ok(reports.every((r) => r.result?.insights.length === 1));
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0], /Секрет|private/);
  items[0].comment = "Новая заметка";
  await request();
  const again = analysis(db, root, client, () => items);
  assert.ok((await again("Неделя", end, true, "a")).result);
  assert.equal((await again("Месяц", end, false, "a")).result, null);
  assert.equal(calls.length, 1);
  assert.equal((await request("b", false)).result, null);
  await request("b");
  assert.equal(calls.length, 2);
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM analysis_events WHERE status='cache'")
      .get()?.n,
    2,
  );
  assert.match(
    String(db.prepare("SELECT usage FROM progress_analysis").get()?.usage),
    /150/,
  );
  configure("GIGACHAT_MODEL=other");
  assert.ok((await request("a", false)).stale);
});
test("Новые данные, таймаут, ошибка и сохранение старого анализа", async (t) => {
  const { request, calls, items, errors } = setup(t);
  const before = await request();
  items[0].exercises[0].sets[0].kg = 75;
  assert.ok((await request("a", false)).stale);
  assert.equal(calls.length, 1);
  for (const code of [408, 400, 429]) {
    errors.push(code);
    const r = await request();
    assert.ok(r.error || r.limited);
    assert.deepEqual(r.result, before.result);
    assert.ok(r.stale);
  }
  assert.equal((await request()).stale, false);
  assert.equal(calls.length, 5);
});
test("Лимиты дневника и приложения, кеш доступен даже при лимите", async (t) => {
  const { request, items, calls } = setup(
    t,
    "ANALYSIS_USER_DAILY=1\nANALYSIS_GLOBAL_DAILY=2",
  );
  await request();
  assert.ok((await request()).result);
  items[0].exercises[0].sets[0].kg = 90;
  items[1].exercises[0].sets[0].kg = 90;
  assert.ok((await request()).limited);
  await request("b");
  assert.ok((await request("c")).limited);
  assert.equal(calls.length, 2);
});
test("Размер контекста и недостаток наблюдений блокируют генерацию", async (t) => {
  const { request, items, calls } = setup(t, "ANALYSIS_INPUT_CHARS=10");
  assert.ok((await request()).error);
  items.splice(1);
  assert.equal((await request()).enough, false);
  assert.equal(calls.length, 0);
});
test("Непроверенный ответ повторяем один раз, затем показываем данные дневника", async t => {
  const { errors, calls, request } = setup(t);
  errors.push(200);
  assert.ok((await request()).result);
  assert.equal(calls.length, 2);
  errors.push(200, 200);
  const fallback = await request("b");
  assert.ok(fallback.localCards?.length);
  assert.ok(fallback.localCards.every(card => !card.explanation && card.evidence.length));
  assert.equal(calls.length, 4);
});
test("Карточки обеих попыток GigaChat сохраняются без локальных дополнений", async t => {
  const { items, errors, request, calls } = setup(t);
  for (const w of items) w.exercises.push({...w.exercises[0], name:"Жим ногами"});
  errors.push(0, 201);
  const cards = (await request()).result!.insights;
  assert.equal(calls.length, 2);
  assert.deepEqual(cards.map(c=>c.refs), [["f0"],["f1"]]);
  assert.ok(cards.slice(0,2).every(c=>c.explanation));
  errors.push(0, 503);
  assert.equal((await request("b")).result!.insights[0].explanation, reply.insights[0].explanation);
});
test("После 503 допустим один повтор, расходы фиксируются", async (t) => {
  const { errors, calls, request, db } = setup(t);
  errors.push(503);
  assert.ok((await request()).result);
  assert.equal(calls.length, 2);
  assert.equal(
    db.prepare("SELECT retries FROM analysis_events").get()?.retries,
    1,
  );
});

import { createApp } from "../server/api";
test("HTTP: проверка не запускает модель, клиент не может сменить владельца или подменить период", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "mf-http-"));
  const app = createApp(root);
  t.after(async () => {
    await app.close();
    rmSync(root, { recursive: true });
  });
  const headers = { host: "127.0.0.1:4318", "x-morph": "1" };
  const url = "/api/analysis";
  const s = await app.inject({
    url: url + "?period=" + encodeURIComponent("Неделя"),
    headers,
  });
  assert.equal(s.statusCode, 200);
  assert.equal(s.json().enough, false);
  for (const payload of [{ period: "Неделя", uid: "b" }, { period: "x" }])
    assert.equal(
      (await app.inject({ url, headers, method: "POST", payload })).statusCode,
      422,
    );
  assert.equal(
    (
      await app.inject({
        url,
        headers,
        method: "POST",
        payload: { period: "Месяц" },
      })
    ).json().result,
    null,
  );
});
test("Изменение данных во время генерации оставляет ответ устаревшим", async (t) => {
  const { request, items } = setup(t);
  const pending = request();
  items[0].exercises[0].sets[0].reps = 9;
  assert.ok((await pending).stale);
  assert.ok((await request("a", false)).stale);
});
import { shift } from "../src/progress";
import { seedDemo } from "../server/demo";
function series(reps: number[], step = 3): Saved[] {
  return reps
    .map((r, i) => ({
      id: String(i),
      day: shift(end, (i - reps.length + 1) * step),
      title: "Тест",
      exercises: [
        {
          name: "Жим лёжа",
          note: "",
          sets: Array.from({ length: 3 }, () => ({ kg: 60, reps: r })),
        },
      ],
    }))
    .reverse();
}
const patterns = (items: Saved[]) =>
  Object.values(context(items, "3 месяца", end).input.facts);
test("Прогресс при неизменном весе и числе подходов", () => {
  const [v] = patterns(series([8, 8, 8, 10, 10, 10]));
  assert.equal(v.category, "Скрытый прогресс");
  assert.match(v.text, /24 до 30/);
  assert.equal(v.confidence, "высокая");
});
test("Стабильный результат требует длительной серии", () => {
  assert.equal(
    patterns(series([8, 8, 8, 8, 8, 8]))[0].category,
    "Стабильный результат",
  );
  assert.deepEqual(patterns(series([8, 8])), []);
  assert.deepEqual(patterns(series([8, 8, 8, 8, 8], 1)), []);
});
test("Аномалии, пропуски и разные варианты не образуют тренд", () => {
  assert.deepEqual(patterns(series([8, 8, 8, 8, 8, 40])), []);
  const items = series([8, 8, 10, 10]);
  items[0].exercises[0].sets[0].kg = null;
  assert.deepEqual(patterns(items), []);
  const varied = series([8, 8, 10, 10]);
  varied[0].exercises[0].name = "Жим лёжа узким хватом";
  assert.deepEqual(patterns(varied), []);
  const missing = series([8, 8, 10, 10]);
  missing[0].exercises[0].sets[0] = { kg: 60, reps: null, done: false };
  assert.deepEqual(patterns(missing), []);
});
test("Больше подходов при том же расчётном максимуме", () => {
  const items = series([8, 8, 8, 8, 8, 8]);
  items
    .slice(0, 3)
    .forEach((w) => w.exercises[0].sets.push({ kg: 60, reps: 8 }));
  const [v] = patterns(items);
  assert.equal(v.category, "Объём и сила");
  assert.match(v.text, /1440 до 1920/);
});
test("Распределение нагрузки и замена упражнений в равных окнах", () => {
  const items = series([8, 9, 10, 8, 9, 10], 16);
  items.slice(0, 3).forEach((w) => (w.exercises[0].name = "Приседания"));
  const categories = patterns(items).map((v) => v.category);
  assert.ok(categories.includes("Распределение нагрузки"));
  assert.ok(categories.includes("Состав программы"));
});
test("Возврат требует повторного подтверждения прежнего результата", () => {
  const items = series([10, 10, 6, 8, 10, 10]);
  items.slice(4).forEach((w) => (w.day = shift(w.day, -15)));
  const v = patterns(items).find((v) => v.category === "После перерыва");
  assert.match(v!.text, /№3/);
  assert.ok(
    !patterns(items.slice(1)).some((v) => v.category === "После перерыва"),
  );
});
test("Интервалы и порядок сравниваются по двум подгруппам без вывода о причине", () => {
  const items = series([8, 8, 10, 8, 10, 8, 10]).reverse();
  let d = shift(end, -21);
  items.forEach((w, i) => {
    if (i) d = shift(d, i % 2 ? 2 : 5);
    w.day = d;
  });
  assert.equal(patterns(items.reverse())[0].category, "Интервалы");
  const order = series([8, 10, 8, 10, 8, 10]);
  order.forEach((w, i) => {
    if (i % 2)
      w.exercises.unshift(
        ...["Приседания", "Жим ногами"].map((name) => ({
          name,
          note: "",
          sets: [{ kg: 50, reps: 5 }],
        })),
      );
  });
  assert.equal(patterns(order)[0].category, "Порядок упражнений");
});
test("Плотность, частота и темп прогресса", () => {
  const workouts = series([7, 8, 7, 8, 7, 8], 16);
  workouts.forEach((w, i) => (w.duration = i < 3 ? 1800 : 3600));
  assert.ok(patterns(workouts).some((v) => v.category === "Плотность занятий"));
  const freq = series([6, 6, 6, 10, 10, 10, 10, 10]);
  freq.slice(5).forEach((w) => (w.day = shift(w.day, -45)));
  assert.ok(patterns(freq).some((v) => v.category === "Частота и результат"));
  const speed = series([8, 8, 8, 8, 8, 8]);
  speed.forEach((w, i) => {
    w.exercises[0].sets.forEach((s) => (s.kg = i < 3 ? 80 : 60));
    w.exercises.push({
      name: "Приседания",
      note: "",
      sets: [{ kg: i < 3 ? 85 : 80, reps: 8 }],
    });
  });
  assert.ok(patterns(speed).some((v) => v.category === "Темп изменений"));
});
test("Демо: числовые факты для подтягиваний — повторы без придуманного веса", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE workouts (id TEXT,day TEXT,payload TEXT)");
  const demoEnd = "2026-12-28";
  seedDemo(db, demoEnd);
  const items = db
    .prepare("SELECT payload FROM workouts ORDER BY day DESC")
    .all()
    .map((row) => JSON.parse(String(row.payload)));
  db.close();
  const next = context(items, "3 месяца", shift(demoEnd, 1));
  assert.equal(next.days, 36);
  assert.ok(Object.keys(next.input.facts).length > 5);
  assert.ok(relayFacts.safeParse(next.input.facts).success);
  assert.throws(() => relayFacts.parse({ f7: next.input.facts.f0 }));
  const list = Object.values(context(items, "3 месяца", demoEnd).input.facts);
  assert.ok(list.length > 5);
  const facts = context(items, "3 месяца", demoEnd).input.facts;
  assert.ok(JSON.stringify(facts).length < 4000);
  assert.ok(list.some(f => f.category === "Группы мышц" && f.text.includes("150 из 542")));
  const model = validate({insights: [
    {title: "Прогресс в жиме", explanation: "Прибавка видна сразу по двум показателям.", refs: ["f3"]},
    {title: "Ноги лидируют", explanation: "На эту группу приходится больше всего подходов.", refs: ["f0"]},
  ]}, facts);
  assert.deepEqual(model.slice(0,2).map(i => i.title), ["Прогресс в жиме", "Ноги лидируют"]);
  assert.equal(model[0].finding, facts.f3.text);
  assert.equal(model.length, 2);
  assert.ok(
    Object.keys(context(items, "Месяц", demoEnd).input.facts).length >= 4,
  );
  const completed = validate(
    reply,
    context(items, "3 месяца", demoEnd).input.facts,
  );
  assert.equal(completed.length, 1);
  assert.equal(completed.filter((v) => v.explanation).length, 1);
  assert.match(
    list.find((v) => v.text.includes("Подтягивания"))!.text,
    /повторений/,
  );
});
