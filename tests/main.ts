import "./gateway";
import "./analysis";
import type { Saved } from "../src/domain";
import { test } from "node:test";
import "./progress";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { decodeDraft } from "../src/drafts";
import { entryExamples } from "../src/catalog";
import { candidates, resolveChoice } from "../server/names";
import { createApp } from "../server/api";
import { checkAnswer, giga } from "../server/giga";
import {
  benchmark,
  performanceLines,
  exerciseTotals,
  revisedExercises,
  revisionConflict,
  forHistory,
  finishedWorkout,
  workoutProblem,
  repsProblem,
  localParse,
  tidySpeech,
  previous,
  stats,
  total,
  workoutSchema,
} from "../src/domain";
test("Жим гантели лежа в списке без подходов сохраняет ID жима гантелей", () => {
  const phrase = "Подтягивания, жим гантели лежа, приседания в Смите.";
  assert.deepEqual(localParse(phrase), localParse(phrase.replace("гантели лежа", "гантелей лёжа")));
  assert.equal(localParse(phrase)[1].name, "Жим гантелей лёжа");
  assert.equal(exerciseKey("жим гантели лежа"), "mf:5");
});
test("Объём упражнения обновляется по отметкам, 1ПМ появляется после последней", () => {
  const e = {
    name: "Жим лёжа",
    note: "",
    sets: [
      { kg: 100, reps: 8, done: true },
      { kg: 60, reps: 8, done: true },
      { kg: 60, reps: 8, done: false },
    ],
  };
  assert.deepEqual(exerciseTotals(e), { volume: 1280, oneRepMax: null });
  e.sets[2].done = true;
  assert.deepEqual(exerciseTotals(e), { volume: 1760, oneRepMax: 124.1 });
  e.sets[0].done = false;
  assert.deepEqual(exerciseTotals(e), { volume: 960, oneRepMax: null });
});
test("1ПМ учитывает диапазон повторов и исключает неполную нагрузку", () => {
  const result = (kg: number | null, reps: number, name = "Приседания") =>
    exerciseTotals({ name, note: "", sets: [{ kg, reps, done: true }] });
  assert.equal(result(80, 1).oneRepMax, 80);
  assert.equal(result(60, 10).oneRepMax, 80);
  assert.equal(result(60, 11).oneRepMax, null);
  assert.equal(result(null, 8).oneRepMax, null);
  assert.deepEqual(result(10, 5, "Подтягивания"), {
    volume: 50,
    oneRepMax: null,
  });
});
test("Диктовка с пропущенными кг, повторами и планом на следующий раз", async () => {
  const draft = await giga("unused", async () => { throw Error("offline"); }).parse(
    "Жим лёжа 70 кг 3 подхода по 8. Последний подход дался тяжело. Тяга верхнего блока 45 кг на 10, 50 на 8 и 55 на 6. Бабочка 3 подхода по 12. И ещё жим гантелей, 8 кг в одну руку. В следующий раз попробовать взять вес побольше.", undefined, true);
  assert.equal(draft.message, "");
  assert.equal(draft.exercises.length, 4);
  assert.deepEqual(draft.exercises[1].sets.map(s => [s.kg,s.reps]), [[45,10],[50,8],[55,6]]);
  assert.equal(draft.exercises[3].sets[0].kg, 8);
  assert.equal(draft.exercises[3].sets[0].reps, null);
  assert.match(draft.exercises[3].note, /вес побольше/);
});
test("Карточки примеров разбираются локально по одной и вместе", async () => {
  let calls = 0;
  const client = giga("unused", async () => {
    calls++;
    throw Error("offline");
  });
  const inputs = entryExamples.map((pair) => pair.join(" "));
  const expected = [
    ["Жим лёжа", Array(3).fill([60, 8])],
    ["Приседания", Array(4).fill([80, 6])],
    ["Подтягивания", [8, 7, 6].map((n) => [null, n])],
  ];
  for (const [i, input] of [...inputs, inputs.join(". ")].entries()) {
    const draft = await client.parse(input);
    assert.equal(draft.message, "");
    assert.equal(draft.metrics.requests, 0);
    assert.deepEqual(
      draft.exercises.map((e) => [e.name, e.sets.map((s) => [s.kg, s.reps])]),
      i === inputs.length ? expected : [expected[i]],
    );
  }
  assert.equal(calls, 0);
});
const example =
  "Подтягивания 8, 7 и 6, последний подход тяжело. Тяга горизонтального блока 35 кг 3 по 8";
const workout = {
  title: "Спина",
  day: "2026-03-10",
  exercises: localParse(example),
};
test("две группы, три подхода, комментарий, без массы тела", () => {
  assert.equal(workout.exercises.length, 2);
  assert.equal(workout.exercises[0].note, "последний подход тяжело");
  assert.deepEqual(stats(workout), { count: 6, reps: 45, volume: 840 });
  assert.equal(total(workout.exercises[0]), 21);
});
test("дробный вес, распознанная речь и неоднозначные фразы", () => {
  assert.equal(
    stats({ ...workout, exercises: localParse("Жим лёжа 62,5 кг 3×8") }).volume,
    1500,
  );
  assert.equal(
    localParse("Жим лежа 60 килограммов. Три подхода по 8 повторений.")[0].sets
      .length,
    3,
  );
  for (const s of [
    "жим 60 8 3",
    "тяга 40",
    "План жим 60 кг 3x8",
    "жим 35 кг 0×5",
    "жим 60 кг 3x0",
    "жим 50 кг 987654321x2",
  ])
    assert.deepEqual(localParse(s), []);
  assert.equal(
    workoutSchema.safeParse({ ...workout, day: "2026-02-31" }).success,
    false,
  );
});
test("сравнение только с более ранней сопоставимой тренировкой", () => {
  const first = {
    ...workout,
    id: "1",
    day: "2026-03-08",
    exercises: localParse("Подтягивания 8, 7, 5"),
  };
  assert.equal(previous(workout, workout.exercises[0], [first])?.diff, 1);
  assert.equal(
    previous(workout, workout.exercises[0], [{ ...first, day: workout.day }]),
    undefined,
  );
});
const text = "Жим лёжа 60 кг 3×8";
const answer = {
  title: "Грудь",
  question: "",
  exercises: [{ ...localParse(text)[0], evidence: text }],
};
test("ответ с чужим весом отклоняется", () => {
  const bad = structuredClone(answer);
  bad.exercises[0].sets[0].kg = 35;
  assert.throws(() => checkAnswer(bad, text));
});
test("справочник исправляет диктовку и повторный разбор локально", async () => {
  const client = giga("unused", async () => {
    throw Error("offline");
  });
  for (const raw of [
    "Режим лежа - 60кг 3 по 10",
    "Жим лёжа-60кг 3 по 10",
    "Режим лёжа — 60кг 3 по 10",
  ]) {
    const clean = tidySpeech(raw);
    assert.equal(clean, "Жим лёжа 60кг 3 по 10");
    for (const input of [raw, clean]) {
      const parsed = await client.parse(input);
      assert.equal(parsed.message, "");
      assert.deepEqual(parsed.exercises, [
        {
          name: "Жим лёжа",
          note: "",
          sets: Array(3).fill({ kg: 60, reps: 10 }),
        },
      ]);
    }
  }
  assert.equal(
    tidySpeech("Режим лежа - шестьдесят кг. Присед со штангой 80 кг"),
    "Жим лёжа шестьдесят кг. Приседания со штангой 80 кг",
  );
  assert.equal(
    tidySpeech("Комментарий: люблю присед."),
    "Комментарий: люблю присед.",
  );
  assert.equal(
    tidySpeech("Тяга Т-грифа 40 кг, соблюдал режим отдыха"),
    "Тяга Т-грифа 40 кг, соблюдал режим отдыха",
  );
});
test("Сокращения раскрываются до разбиения фраз и сохраняют подходы", async () => {
  const client = giga("unused", async () => {
    throw Error("offline");
  });
  for (const phrase of [
    "тяга верх. блок",
    "Тяга верх блок",
    "тяга верх.блок",
    "Тяга верхнего блока - тяга верх. блок",
  ]) {
    const parsed = await client.parse(phrase + " 35 кг 3 по 10");
    assert.equal(parsed.metrics.requests, 0);
    assert.equal(parsed.message, "");
    assert.deepEqual(parsed.exercises, [
      {
        name: "Тяга верхнего блока",
        note: "",
        sets: Array(3).fill({ kg: 35, reps: 10 }),
      },
    ]);
  }
  assert.equal(
    exerciseKey("тяга верх. блок"),
    exerciseKey("Тяга верхнего блока"),
  );
  assert.equal(localParse("тяга верх. блок")[0].sets[0].reps, null);
  const result = localParse(
    "тяга верх. блока узк. хватом 35 кг 3 по 10. Жим гант. лёжа 12.5 кг 2 по 8. Присед 60 кг 4 по 6",
  );
  assert.deepEqual(
    result.map((e) => e.name),
    ["Тяга верхнего блока узким хватом", "Жим гантелей лёжа", "Приседания"],
  );
  assert.equal(result[1].sets[0].kg, 12.5);
  assert.equal(
    localParse(
      "Тяга верх. блок 35 кг 3 по 10. Тяга верхнего блока 40 кг 2 по 6",
    ).length,
    2,
  );
  assert.equal(tidySpeech("Жим гант. 20 кг"), "Жим гант 20 кг");
});
test("Неоднозначное сокращение сохраняется в карточке после запроса модели", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-short-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const sent: string[] = [];
  const client = giga(root, async (url, init) => {
    if (String(url).includes("oauth"))
      return Response.json({
        access_token: "token",
        expires_at: Date.now() + 3600000,
      });
    const { fragments } = JSON.parse(
      JSON.parse(String(init?.body)).messages[1].content,
    );
    sent.push(...fragments.map((p: { text: string }) => p.text));
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              fragments: [
                {
                  id: fragments[0].id,
                  question: "В каком положении выполнялся жим гантелей?",
                  exercises: [],
                },
              ],
            }),
          },
        },
      ],
    });
  });
  const result = await client.parse(
    "Тяга верх. блок 35 кг 3 по 10. Жим гант. 20 кг 2 по 8",
  );
  assert.equal(sent.length,1); assert.match(sent[0],/Тяга.*Жим гант/);
  assert.deepEqual(
    result.exercises.map((e) => e.name),
    ["Тяга верхнего блока", "Жим гант"],
  );
  assert.equal(result.message, "");
  assert.equal(result.exercises[1].sets.length, 2);
});
test("Команда добавления и явно названное число подходов после повторов", async () => {
  const client = giga("unused", async () => {
    throw Error("offline");
  });
  const expected = localParse("Тяга горизонтального блока 30 кг 2 по 10");
  for (const line of [
    "Добавь упражнение Тяга горизонтального блока 30 кг 10 по 2 подхода.",
    "Тяга горизонтального блока 30 кг 10 повторений по 2 подхода",
    "Добавь упражнение: горизонтальная тяга 30 кг 2 по 10",
  ]) {
    const parsed = await client.parse(line);
    assert.equal(parsed.message, "");
    assert.equal(parsed.metrics.requests, 0);
    assert.deepEqual(parsed.exercises, expected);
  }
  assert.equal(localParse("Жим лёжа 30 кг 10 по 2")[0].sets.length, 10);
});
test("числа из диктовки и неоднозначный порядок", async () => {
  assert.deepEqual(
    localParse(
      "Жимлёжа шестьдесят килограммов три подхода по восемь повторений.",
    ),
    localParse(text),
  );
  const result = await giga("unused", async () => {
    throw Error("offline");
  }).parse("Жим 60 8 3");
  assert.equal(result.mode, "Ручной ввод");
  assert.match(result.message, /порядок чисел/);
});
test("OAuth, структура ответа и повтор при повреждённом JSON", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-test-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  let calls = 0;
  const mock = async (url: any, options?: RequestInit) => {
    calls++;
    if (String(url).includes("oauth"))
      return Response.json({
        access_token: "x",
        expires_at: Date.now() + 1800000,
      });
    assert.equal(
      JSON.parse(String(options?.body)).response_format.type,
      "json_schema",
    );
    return Response.json({
      choices: [
        {
          message: {
            content:
              calls === 2
                ? "oops"
                : JSON.stringify({
                    fragments: [
                      {
                        ...answer,
                        id: 0,
                        exercises: answer.exercises.map((e) => ({
                          ...e,
                          catalogId: 0,
                          sets: [{ kg: 60, reps: 8, count: 3 }],
                        })),
                      },
                    ],
                  }),
          },
        },
      ],
    });
  };
  const result = await giga(root, mock as typeof fetch).parse(
    "Запиши мне " + text,
  );
  assert.equal(calls, 3);
  assert.equal(result.mode, "GigaChat");
});
test("429 с долгим ожиданием сразу переключается на правила", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-test-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const client = giga(
    root,
    async () =>
      new Response("", { status: 429, headers: { "retry-after": "120" } }),
  );
  assert.equal(
    (await client.parse("Тяга 60 кг 3 по 8")).mode,
    "Локальный разбор",
  );
});
test("локальный API, идемпотентность, запись на диск и перезапуск", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-test-"));
  let app = createApp(root);
  t.after(async () => {
    await app.close();
    rmSync(root, { recursive: true });
  });
  const headers = {
    host: "127.0.0.1:4318",
    "x-morph": "1",
    "idempotency-key": randomUUID(),
  };
  const url = "/api/workouts";
  const post = (payload: any) =>
    app.inject({ method: "POST", url, headers, payload });
  const batch = await Promise.all(
    Array.from({ length: 20 }, () => post(workout)),
  );
  assert.equal(batch.filter((r) => r.statusCode === 201).length, 1);
  assert.equal(
    (await post({ ...workout, title: "Моя запись" })).statusCode,
    409,
  );
  assert.equal((await post({ ...workout, exercises: [] })).statusCode, 422);
  assert.equal(
    (
      await app.inject({
        url,
        headers: { ...headers, origin: "https://example.org" },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (await post({ ...workout, source: "расшифровка" })).statusCode,
    422,
  );
  await app.close();
  app = createApp(root);
  const result = await app.inject({ url, headers });
  assert.equal(result.json().length, 1);
  assert.equal(result.json()[0].source, undefined);
  assert.deepEqual(result.json()[0].exercises, workout.exercises.map(e => ({
    ...e, exerciseId: exerciseKey(e.name),
  })));
  assert.equal(result.json()[0].stats.volume, 840);
});
test("Only checked sets contribute, older workouts still count", () => {
  const e = {
    name: "Жим",
    note: "",
    sets: [
      { kg: 60, reps: 8, done: true },
      { kg: 80, reps: 6, done: false },
    ],
  };
  const w = workoutSchema.parse({
    ...workout,
    duration: 82,
    comment: "OK",
    exercises: [e],
  });
  assert.deepEqual(stats(w), { count: 1, reps: 8, volume: 480 });
  assert.equal(total(e), 8);
  assert.equal(
    previous(w, e, [
      {
        ...workout,
        id: "x",
        day: "2025-01-01",
        exercises: [{ ...e, sets: [{ kg: 60, reps: 7 }] }],
      },
    ])?.diff,
    1,
  );
  assert.equal(workoutSchema.safeParse({ ...w, duration: -1 }).success, false);
});
test("Исправление расшифровки сохраняет отметки совпавшего упражнения", () => {
  const before = {
    name: "Жим",
    note: "тяжело",
    noteEdited: true,
    sets: [{ kg: 60, reps: 8, done: true }],
  };
  const [after] = revisedExercises(
    [before],
    [
      {
        ...before,
        note: "",
        sets: [
          { kg: 70, reps: 8 },
          { kg: 70, reps: 6 },
        ],
      },
    ],
  );
  assert.deepEqual(after.sets, [
    { kg: 70, reps: 8, done: true },
    { kg: 70, reps: 6, done: false },
  ]);
  assert.equal(after.note, before.note);
});
test("Подтягивания без отягощения с перечислением повторов", async () => {
  const client = giga("unused", async () => {
    throw Error("offline");
  });
  const d = await client.parse(
    "Тренировка спина трицепс подтягивания узким хватом 3 подхода 8 7 6.",
  );
  assert.equal(d.message, "");
  assert.equal(d.exercises[0].name, "Подтягивания узким хватом");
  assert.deepEqual(
    d.exercises[0].sets,
    [8, 7, 6].map((reps) => ({ kg: null, reps })),
  );
  assert.deepEqual(
    localParse("Подтягивания узким хватом три подхода восемь, семь и шесть."),
    d.exercises,
  );
  assert.equal(
    localParse("Подтягивания 10 кг 3 подхода 8 7 6")[0].sets[1].kg,
    10,
  );
  assert.equal(
    (await client.parse("Подтягивания 3 подхода 8 7")).mode,
    "Ручной ввод",
  );
});
test("Неполные записи дают редактируемые строки без вымышленных значений", async () => {
  const phrase = "Жим лежа 60 килограмм 3 подхода";
  const w = await giga("unused", async () => {
    throw Error("offline");
  }).parse(phrase);
  assert.deepEqual(
    w.exercises[0].sets,
    Array(3).fill({ kg: 60, reps: null, done: false }),
  );
  for (const [input, n, kg, reps] of [
    ["Жим лёжа", 1, null, null],
    ["Жим лёжа 60 кг", 1, 60, null],
    ["Жим лёжа 3 подхода", 3, null, null],
    ["Жим лёжа 3 по 8", 3, null, 8],
    ["Жим лёжа 10 повторений", 1, null, 10],
    ["Подтягивания 3 подхода", 3, null, null],
    ["Тяга 40 кг 8 повторений", 1, 40, 8],
  ] as const) {
    const exercise = localParse(input)[0];
    assert.equal(exercise?.sets.length, n, input);
    assert.equal(exercise.sets[0].reps, reps, input);
    assert.equal(exercise.sets[0].kg, kg, input);
  }
  const mixed = { ...workout, exercises: w.exercises };
  assert.equal(stats(mixed).count, 0);
  w.exercises[0].sets[0].done = true;
  assert.equal(workoutSchema.safeParse(mixed).success, false);
  w.exercises[0].sets[0].reps = 8;
  assert.equal(workoutSchema.safeParse(mixed).success, true);
  assert.deepEqual(stats(mixed), { count: 1, reps: 8, volume: 480 });
  const model = {
    title: "Жим",
    question: "",
    exercises: [
      {
        name: "Жим лежа",
        note: "",
        sets: Array(3).fill({ kg: 60, reps: -1 }),
        evidence: phrase,
      },
    ],
  };
  assert.equal(checkAnswer(model, phrase).exercises[0].sets[0].reps, null);
});
import { catalog, normalizeName, exerciseKey } from "../src/catalog";
test("Справочник сохраняет варианты хвата, неизвестные названия и инвентарь", () => {
  assert.equal(new Set(catalog.map((x) => x.name)).size, 115);
  for (const name of ["Ржим лёжа", "Рем лежа", "Режим лёжа", "Жим штанги лежа"])
    assert.equal(normalizeName(name), "Жим лёжа");
  assert.equal(normalizeName("Молотки"), "Молотковые сгибания");
  assert.equal(normalizeName("Жим гантелий сидя"), "Жим гантелей сидя");
  assert.equal(normalizeName("Моё упражнение"), "Моё упражнение");
  assert.notEqual(
    exerciseKey("Жим лёжа узким хватом"),
    exerciseKey("Жим лёжа"),
  );
  assert.notEqual(exerciseKey("Жим гантелей лёжа"), exerciseKey("Жим лёжа"));
});
test("Ошибки голосового теста — дробный вес, список повторов и отменённый вес", async () => {
  const client = giga("unused", async () => {
    throw Error("offline");
  });
  const pairs = (e: (typeof workout.exercises)[number]) =>
    e.sets.map((s) => [s.kg, s.reps]);
  const a = await client.parse(
    "Жим гантелей сидя по 12,5 кг на руку, 2 по 10.",
  );
  assert.deepEqual(pairs(a.exercises[0]), [
    [12.5, 10],
    [12.5, 10],
  ]);
  const b = await client.parse(
    "Подтягивания с дополнительным весом 10 кг 6 5 4.",
  );
  assert.deepEqual(pairs(b.exercises[0]), [
    [10, 6],
    [10, 5],
    [10, 4],
  ]);
  const c = await client.parse(
    "Режим лёжа 70 нет 60 кг, 2 по 8, потом отжимания 15 и 12.",
  );
  assert.equal(c.exercises[0].name, "Жим лёжа");
  assert.deepEqual(c.exercises.map(pairs), [
    [
      [60, 8],
      [60, 8],
    ],
    [
      [null, 15],
      [null, 12],
    ],
  ]);
  assert.deepEqual(
    localParse("Скручивания 2 подхода по 20, нет, по 15")[0].sets.map(
      (s) => s.reps,
    ),
    [15, 15],
  );
  assert.equal(
    (
      await client.parse(
        "Сегодня спина и трицепс, подтягивания узким хватом, 3 подхода: 8, 7, 6.",
      )
    ).title,
    "Спина и трицепс",
  );
  assert.deepEqual(
    localParse(
      "Режим лёжа: первый подход: 40 кг на 12, второй — 50 на 10, третий — 60 на 8.",
    ).map(pairs),
    [
      [
        [40, 12],
        [50, 10],
        [60, 8],
      ],
    ],
  );
});
test("Повторный разбор удаляет старый автоматический комментарий", () => {
  const e = {
    name: "Молотки",
    note: "и подхода",
    sets: [{ kg: null, reps: 9, done: true }],
  };
  const [a] = revisedExercises(
    [e],
    [{ ...e, name: "Молотковые сгибания", note: "" }],
  );
  assert.equal(a.note, "");
  assert.equal(a.sets[0].done, true);
});
test("Расшифровка упражнения не дублируется в комментарии", () => {
  const response = structuredClone(answer);
  response.exercises[0].note = text;
  assert.equal(checkAnswer(response, text).exercises[0].note, "");
});
test("Комментарий после точки остаётся у предыдущего упражнения (второй тест, №19)", async () => {
  const client = giga("unused", async () => {
    throw Error("offline");
  });
  const draft = await client.parse(
    "Тяга верхнего блока узким хватом — 45 кг, 3 по 10. Последний подход — тяжка. Потом молотки по 8 кг на руку 2 по 12.",
  );
  assert.equal(draft.exercises.length, 2);
  assert.deepEqual(
    draft.exercises.map((e) => [
      e.name,
      e.note,
      e.sets.length,
      e.sets[0].kg,
      e.sets[0].reps,
    ]),
    [
      [
        "Тяга верхнего блока узким хватом",
        "Последний подход — тяжка",
        3,
        45,
        10,
      ],
      ["Молотковые сгибания", "", 2, 8, 12],
    ],
  );
  for (const comment of [
    "Последний подход — тажка",
    "Последний подход — легко",
    "Последний подход: до отказа",
    "Последний подход дался тяжело",
  ]) {
    const r = await client.parse("Жим лёжа 55 кг 2 по 8. " + comment + ".");
    assert.equal(r.exercises[0].note, comment);
  }
});
test("Смешанная диктовка: серии без запятых, повторы перед числом подходов и смена веса", async () => {
  const d = await giga("unused", async () => {
    throw Error("offline");
  }).parse(
    "Тренировка: спина плюс трицепс, подтягивание узким хватом 8 7 6. Горизонтальная тяга — 35 кг 10 на 4 подхода, вертикальная тяга — 40 кг, 10 повторений 4 подхода. Тренажёр на Широчайшие: 25 кг 10 на повторений и 2 подхода и 30 кг 8 повторений, 1 подход.",
  );
  assert.equal(d.title, "Спина и трицепс");
  assert.equal(d.message, "");
  assert.deepEqual(
    d.exercises.map((e) => e.name),
    [
      "Подтягивания узким хватом",
      "Тяга горизонтального блока",
      "Тяга верхнего блока",
      "Тренажёр на широчайшие",
    ],
  );
  assert.deepEqual(
    d.exercises.map((e) => e.sets.map((s) => [s.kg, s.reps])),
    [
      [
        [null, 8],
        [null, 7],
        [null, 6],
      ],
      Array(4).fill([35, 10]),
      Array(4).fill([40, 10]),
      [
        [25, 10],
        [25, 10],
        [30, 8],
      ],
    ],
  );
  assert.equal(
    localParse("Жим лёжа 10 кг 8 на 12 подходов и 20 кг 5 на 10 подходов")
      .length,
    0,
  );
  assert.deepEqual(localParse("Жим 60 8 3"), []);
});
test("Свободная диктовка с тремя числами доходит до модели, частичный ответ сохраняет упражнения", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-test-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const phrase = "В конце сделал выходы на кольцах 7 6 5. Потом жим 60 8 3";
  let calls = 0;
  const client = giga(root, async (url, init) => {
    if (String(url).includes("oauth"))
      return Response.json({
        access_token: "token",
        expires_at: Date.now() + 3600000,
      });
    calls++;
    const sent = JSON.parse(String(init?.body));
    assert.equal(JSON.parse(sent.messages[1].content).fragments.length, 1);
    const value = {
      id: 0,
      question: "",
      exercises: [
        {
          catalogId: 0,
          name: "Выходы на кольцах",
          note: "",
          sets: [7, 6, 5].map((reps) => ({ kg: -1, reps, count: 1 })),
          evidence: "выходы на кольцах 7 6 5",
        },
      ],
    };
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              fragments: [{...value,question:"Сколько подходов в жиме и какой вес?"}],
            }),
          },
        },
      ],
    });
  });
  const d = await client.parse(phrase);
  assert.equal(calls, 1);
  assert.equal(d.mode, "GigaChat");
  assert.match(d.message, /жиме/);
  assert.equal(d.exercises[0].sets.length, 3);
});
test("Ответ без последнего упражнения и без уточнения отклоняется", () => {
  assert.throws(
    () => checkAnswer(answer, text + ". Подтягивания 8 7 6"),
    /coverage/,
  );
});
test("Разговорное числительное подтверждает повторы, постороннее число запрещено", () => {
  const evidence = "В тяге с 35 кг сделал десятку в каждом из 4 подходов.";
  const ex = {
    name: "Тяга",
    note: "",
    sets: Array(4).fill({ kg: 35, reps: 10 }),
    evidence,
  };
  const a = { title: "Спина", question: "", exercises: [ex] };
  assert.equal(checkAnswer(a, evidence).exercises[0].sets.length, 4);
  ex.sets[0] = { kg: 35, reps: 13 };
  assert.throws(() => checkAnswer(a, evidence));
});
test("После двух некорректных ответов остаются только подтверждённые карточки", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-test-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  let calls = 0;
  const client = giga(root, async (url, init) => {
    if (String(url).includes("oauth"))
      return Response.json({
        access_token: "token",
        expires_at: Date.now() + 3600000,
      });
    if (++calls === 2)
      assert.match(
        JSON.parse(String(init?.body)).messages[0].content,
        /Повторная попытка/,
      );
    const value = {
      ...answer,
      exercises: [
        ...answer.exercises,
        {
          name: "Кольца",
          note: "",
          sets: [{ kg: 200, reps: 8 }],
          evidence: "Дальше кольца 8 раз",
        },
      ],
    };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(value) } }],
    });
  });
  const d = await client.parse(text + ". Дальше кольца 8 раз");
  assert.equal(calls, 2);
  assert.equal(d.exercises.length, 1);
  assert.equal(d.exercises[0].sets[0].kg, 60);
  assert.match(d.message, /Часть записи/);
});
test("Модель меняет локальный ID и сохраняет свои заметки в тексте и голосе", async t => {
  const root = mkdtempSync(join(tmpdir(),"morph-priority-"));
  t.after(()=>rmSync(root,{recursive:true}));
  writeFileSync(join(root,".env"),"GIGACHAT_CREDENTIALS=test-only");
  const source = "Жим лёжа 60 кг 3 по 8. Последний подход тяжело";
  const sent:any[]=[];
  const client=giga(root,async(url,init)=>{
    if(String(url).includes("oauth"))return Response.json({access_token:"test",expires_at:Date.now()+3600000});
    const body=JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    sent.push(body);
    const row={catalogId:5,name:"Жим лёжа",note:"тяжело",evidence:body.fragments[0].text,sets:[{kg:60,reps:8,count:3}]};
    return Response.json({choices:[{message:{content:JSON.stringify({fragments:[{id:0,question:"",exercises:[row]}]})}}]});
  });
  for (const voice of [false,true]) {
    const d=await client.parse(source,undefined,voice);
    assert.equal(d.exercises[0].name,"Жим гантелей лёжа");
    assert.equal(d.exercises[0].note,"тяжело");
    assert.equal(d.metrics?.requests,1);
    assert.equal(sent.at(-1).draft[0][0],"Жим лёжа");
    assert.ok(sent.at(-1).catalog.some(([id]:number[])=>id===5));
  }
});
const dictatedSeries = "Разгибание ног — 25 кг на 10 повторений, 30 кг на 11 повторений, 35 кг на 9 повторений. Последний подход — тяжело жим лёжа. 30 кг на 10 повторений, 40 кг на 10 повторений, 45 кг на 6 повторений, 45 кг на 5 повторений. Тяга верхнего блока: 20 кг на 10, 30 кг на 10, 45 кг на 8, 40 кг на 10.";
test("Диктовка: границы серий и заметка не зависят от точек", async () => {
  const client = giga("unused", async () => { throw Error("offline"); });
  for (const sentence of [dictatedSeries, dictatedSeries.replaceAll(".", ""),
    dictatedSeries.replace("тяжело жим", "тяжело. Жим"),
    "Присед 60 кг 3 по 10 повторений, " + dictatedSeries]) {
    const result = await client.parse(sentence, undefined, true);
    const [legs, bench, pull] = result.exercises.slice(-3);
    assert.equal(result.message, "");
    assert.equal(legs.name, "Разгибание ног в тренажёре");
    assert.equal(legs.note, "Последний подход — тяжело");
    assert.equal(bench.name, "Жим лёжа");
    assert.equal(bench.note, "");
    assert.deepEqual([legs,bench,pull].map(e=>e.sets.map(s=>[s.kg,s.reps])),
      [[[25,10],[30,11],[35,9]],[[30,10],[40,10],[45,6],[45,5]],[[20,10],[30,10],[45,8],[40,10]]]);
  }
});
test("Голос и текст проверяются целиком одним запросом каждый", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-review-"));
  t.after(() => rmSync(root, {recursive:true}));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const sent: any[] = [];
  const client = giga(root,async (url,init)=>{
    if(String(url).includes("oauth")) return Response.json({access_token:"test",expires_at:Date.now()+60000});
    const body = JSON.parse(String(init?.body));
    sent.push(JSON.parse(body.messages[1].content));
    return Response.json({choices:[{message:{content:JSON.stringify({
      fragments:[{id:0,question:"",exercises:[]}]
    })}}]});
  });
  await client.parse(dictatedSeries);
  assert.equal(sent.shift().source,"text");
  const result = await client.parse(dictatedSeries,undefined,true);
  assert.equal(sent.length,1);
  assert.equal(sent[0].voiceReview,true);
  assert.equal(sent[0].fragments.length,1);
  assert.equal(sent[0].draft.length,3);
  assert.equal(sent[0].draft[0][2],"Последний подход — тяжело");
  assert.match(sent[0].fragments[0].text,/25 кг.*тяжело.*жим.*Тяга верхнего/);
  assert.equal(result.mode,"GigaChat");
  assert.equal(result.exercises.length,3);
});
test("Сервер сохраняет выбранную моделью привязку заметки",()=>{
  const a="Приседания 80 кг 3 по 8", b="Жим лёжа 60 кг 3 по 10", note="Последний подход — тяжело";
  const rows=checkAnswer({title:"",question:"",exercises:[
    {name:"Приседания",note:"",sets:Array(3).fill({kg:80,reps:8}),evidence:a},
    {name:"Жим лёжа",note,sets:Array(3).fill({kg:60,reps:10}),evidence:note+" "+b}
  ]},a+". "+note+" "+b,[],true,true).exercises;
  assert.deepEqual(rows.map(e=>e.note),["",note]);
});

test("Голос: модель объясняет свободную фразу, подмена чисел не затирает локальные подходы", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-voice-"));
  t.after(() => rmSync(root, {recursive:true}));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const client = giga(root,async (url,init)=>{
    if(String(url).includes("oauth")) return Response.json({access_token:"test",expires_at:Date.now()+3600000});
    const { fragments } = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    const evidence = fragments[0].text;
    const free = evidence.includes("фермера");
    const row = {catalogId:0, name:free?"Прогулка фермера":"Жим лёжа",note:free?"далось нелегко":"",
      sets:[{kg:free?40:95,reps:8,count:1}],evidence};
    return Response.json({choices:[{message:{content:JSON.stringify({
      fragments:[{id:0,question:"",exercises:[row]}]
    })}}]});
  });
  const result = await client.parse("Прогулка фермера 40 кг 8 раз далось нелегко",undefined,true);
  assert.equal(result.mode,"GigaChat");
  assert.equal(result.exercises[0].note,"далось нелегко");
  const fallback = await client.parse("Жим лёжа 60 кг 3 по 8",undefined,true);
  assert.equal(fallback.mode,"Локальный разбор");
  assert.deepEqual(fallback.exercises[0].sets.map(s=>s.kg),[60,60,60]);
  assert.equal(fallback.metrics?.requests,1);
});

test("Без модели сохраняются и подходы вне справочника", async () => {
  const d = await giga("unused", async () => {
    throw Error("offline");
  }).parse("Жим лёжа 60 кг 3 по 8 и тяга на кольцах 5 раз. Подтягивания 8 7 6");
  assert.deepEqual(
    d.exercises.map((e) => e.name),
    ["Жим лёжа", "Тяга на кольцах", "Подтягивания"],
  );
  assert.equal(d.message, "");
});
test("Вес в одну руку и число подходов после повторений", () => {
  const [row] = localParse("Жим гантелей в наклоне 12 кг в одну руку — 15 повторений по 4 подхода");
  assert.equal(row.name, "Жим гантелей на наклонной скамье");
  assert.deepEqual(row.sets.map(s => [s.kg,s.reps]), Array(4).fill([12,15]));
});
test("Ошибочный ID не удаляет данные и не создаёт синоним", () => {
  for (const name of ["Протяжка на кольцах", ""]) {
    const evidence = (name + " 12 кг 8 повторений").trim();
    const result = checkAnswer({title:"", question:"", exercises:[
      {name, evidence, catalogId:99999, sets:[{kg:12,reps:8}], note:""},
    ]}, evidence, [], true, true);
    assert.equal(result.exercises[0].name, name);
    assert.equal(result.exercises[0].suggestedAlias, undefined);
    assert.equal(result.exercises[0].sets[0].reps, 8);
  }
});
test("Повторный разбор указывает точный фрагмент с пропущенным повтором", async () => {
  const d = await giga("unused", async () => {
    throw Error("offline");
  }).parse("Жим лёжа 60 кг 2 по 8. Подтягивания 3 подхода 8 7");
  assert.equal(d.issues?.[0].index, 1);
  assert.equal(d.issues?.[0].fragment, "Подтягивания 3 подхода 8 7");
  assert.match(d.message, /подходов — 3, значений повторений — 2/);
  assert.match(
    revisionConflict(workout.exercises, d.exercises),
    /Подтягивания/,
  );
});
test("Персональные исправления и отметки переживают разбор и не попадают в историю как служебные поля", () => {
  const before = {
    name: "Жим лёжа",
    note: "Мой комментарий",
    noteEdited: true,
    sets: [
      { kg: 62.5, kgEdited: true, reps: 9, repsEdited: true, done: true },
      { kg: null, kgEdited: true, reps: 7, done: false },
    ],
  };
  const parsed = localParse("Жим лёжа 60 кг 2 по 8");
  const [after] = revisedExercises([before], parsed);
  assert.deepEqual(after.sets[0], before.sets[0]);
  assert.equal(after.sets[1].kg, null);
  assert.equal(after.sets[1].reps, 8);
  assert.equal(after.note, before.note);
  assert.equal(revisionConflict([before], parsed), "");
  assert.match(
    revisionConflict([before], [{ ...before, sets: before.sets.slice(1) }]),
    /число подходов/,
  );
  const clean = forHistory({ ...workout, exercises: [after] });
  assert.equal(finishedWorkout.safeParse(clean).success, true);
  assert.doesNotMatch(JSON.stringify(clean), /Edited/);
});
test("Черновик допускает незаполненные поля, сохраняет правки и проверяет структуру при восстановлении", () => {
  const d = {
    time: 1,
    started: 1,
    key: randomUUID(),
    screen: "editor",
    draft: {
      ...workout,
      exercises: [
        {
          name: "",
          note: "",
          sets: [{ kg: null, reps: null, kgEdited: true }],
        },
      ],
    },
  };
  assert.equal(
    decodeDraft(JSON.stringify(d))?.draft.exercises[0].sets[0].kgEdited,
    true,
  );
  const minimized = decodeDraft(JSON.stringify({ ...d, screen: "home" }));
  assert.equal(minimized?.screen, "home");
  assert.equal(minimized?.started, d.started);
  assert.deepEqual(minimized?.draft, d.draft);
  assert.equal(decodeDraft("broken"), undefined);
  assert.equal(decodeDraft(JSON.stringify({ ...d, draft: {} })), undefined);
});
test("Оба дневника принимают 3 на 8 и локальную дату после полуночи", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T22:15:00Z") });
  const root = mkdtempSync(join(tmpdir(), "morph-midnight-"));
  const app = createApp(root);
  t.after(async () => {
    await app.close();
    rmSync(root, { recursive: true });
  });
  for (const prefix of ["/api", "/demo/api"]) {
    const headers = { host: "127.0.0.1:4318", "x-morph": "1", "x-morph-offset": "-180" };
    const parsed = await app.inject({
      method: "POST", url: prefix + "/parse", headers,
      payload: { text: "Жим лёжа 60 кг, 3 на 8." },
    });
    const { exercises } = parsed.json();
    assert.equal(exercises.length, 1);
    assert.deepEqual(exercises[0].sets.map((s: {kg:number,reps:number}) => [s.kg,s.reps]),
      [[60,8],[60,8],[60,8]]);
    for (const day of ["2027-01-01", "2027-01-02"]) {
      const saved = await app.inject({
        method: "POST", url: prefix + "/workouts",
        headers: { ...headers, "idempotency-key": randomUUID() },
        payload: { ...workout, day },
      });
      assert.equal(saved.statusCode, day === "2027-01-01" ? 201 : 422);
    }
  }
});

test("API отклоняет будущую дату и отсутствие выполненных подходов без записи в БД", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-rules-"));
  const app = createApp(root);
  t.after(async () => {
    await app.close();
    rmSync(root, { recursive: true });
  });
  const headers = {
    host: "127.0.0.1:4318",
    "x-morph": "1",
    "idempotency-key": randomUUID(),
  };
  const url = "/api/workouts";
  for (const payload of [
    { ...workout, day: "2099-01-01" },
    {
      ...workout,
      exercises: [
        { name: "Тяга", note: "", sets: [{ kg: 10, reps: 2, done: false }] },
      ],
    },
  ]) {
    const r = await app.inject({ url, headers, method: "POST", payload });
    assert.equal(r.statusCode, 422);
    assert.match(r.json().error, /дату|подход/i);
  }
  assert.deepEqual((await app.inject({ url, headers })).json(), []);
});
test("Ошибка проверки поля содержит название упражнения и номер подхода", () => {
  const w = structuredClone(workout);
  w.exercises[1].sets[1].kg = 700;
  const result = finishedWorkout.safeParse(w);
  assert.ok(!result.success);
  const problem = workoutProblem(result.error, w);
  assert.equal(problem.title, "Тяга горизонтального блока");
  assert.match(problem.message, /Подход 2.*вес/);
  assert.doesNotMatch(problem.message, /500/);
});
test("Нельзя подменить упражнение, вес, число подходов и повторы одним числом", () => {
  const evidence = "На кольцах получилось сделать 5 повторений";
  const validate = (name: string, kg: number, reps: number, count = 1) =>
    checkAnswer(
      {
        title: "",
        question: "",
        exercises: [
          { name, evidence, note: "", sets: Array(count).fill({ kg, reps }) },
        ],
      },
      evidence,
    );
  assert.throws(() => validate("Жим лёжа", -1, 5));
  assert.throws(() => validate("Кольца", 5, 5));
  assert.throws(() => validate("Кольца", -1, 5, 5));
  assert.equal(validate("Кольца", -1, 5).exercises[0].sets[0].kg, null);
});
test("Проверка ролей различает разговорный оборот, количество серий и нагрузку", () => {
  const evidence = "На кольцах получилось сделать 2 выхода по 5 повторений";
  const result = checkAnswer(
    {
      title: "",
      question: "",
      exercises: [
        {
          name: "Выходы на кольцах",
          evidence,
          note: "",
          sets: Array(2).fill({ kg: -1, reps: 5 }),
        },
      ],
    },
    evidence,
  );
  assert.equal(result.exercises[0].sets.length, 2);
});
test("При конфликте количества сначала пробуем модель, при сбое сохраняем понятную часть", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-mismatch-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  let calls = 0;
  const d = await giga(root, async () => {
    calls++;
    throw Error();
  }).parse("Жим лёжа 60 кг 2 по 8. Подтягивания 3 подхода 8 7");
  assert.equal(calls, 1);
  assert.equal(d.exercises.length, 1);
  assert.equal(d.issues?.length, 1);
  assert.match(d.message, /Подтягивания/);
});
test("При лимите API сохраняются локальные упражнения и видно место сбоя", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-rate-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const result = await giga(
    root,
    async () =>
      new Response("", { status: 429, headers: { "retry-after": "120" } }),
  ).parse("Жим лёжа 60 кг 2 по 8. На кольцах получилось 5 повторений");
  assert.equal(result.exercises.length, 1);
  assert.match(result.message, /кольцах.*Лимит/);
});
test("Пропажа повторов в выполненной строке требует подтверждения", () => {
  const before = {
    ...answer.exercises[0],
    sets: [{ kg: 60, reps: 8, done: true }],
  };
  assert.match(
    revisionConflict(
      [before],
      [{ ...before, sets: [{ kg: 60, reps: null, done: false }] }],
    ),
    /отметка/,
  );
});
test("Семантическая привязка учитывает инвентарь, положение и хват без подмены", () => {
  for (const [phrase, name] of [
    ["Пожал лёжа", "Жим лёжа"],
    ["Подтянулся узким", "Подтягивания узким хватом"],
    ["Потянул верхний блок", "Тяга верхнего блока"],
    ["Сидя выжал гантели", "Жим гантелей сидя"],
    ["Подтянулся на турнике обратным хватом", "Подтягивания обратным хватом"],
    ["Лёжа жал гантели", "Жим гантелей лёжа"],
    ["Притянул рукоять верхнего блока к груди", "Тяга верхнего блока к груди"],
  ]) {
    const options = candidates(phrase);
    assert.ok(options.length <= 5);
    const choice = options.find((o) => o.name === name);
    assert.ok(choice, phrase);
    assert.equal(resolveChoice(choice.id, phrase, options), name);
  }
  const lying = candidates("пожал лёжа");
  assert.throws(() => resolveChoice(lying[0].id, "жал гантели лёжа", lying));
  assert.throws(() =>
    resolveChoice(lying[0].id, "пожал лёжа узким хватом", lying),
  );
  assert.throws(() => resolveChoice(lying[0].id, "пожал лёжа", []));
  assert.throws(() => resolveChoice(9999, "пожал лёжа", lying));
  assert.deepEqual(candidates("Сделал жим 3 по 8"), []);
});
test("Выбор GigaChat в одном запросе сохраняет каноническое имя, порядок и проверку чисел", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-name-"));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  let calls = 0;
  const client = giga(root, async (url, init) => {
    if (String(url).includes("oauth"))
      return Response.json({
        access_token: "token",
        expires_at: Date.now() + 3600000,
      });
    calls++;
    const body = JSON.parse(String(init?.body));
    const { fragments } = JSON.parse(body.messages[1].content);
    assert.equal(fragments.length, 1);
    const [one] = fragments;
    const [first,middle,last]=one.text.split(". ");
    const choice=JSON.parse(body.messages[1].content).catalog.find(([,n]:[number,string])=>n==="Тяга верхнего блока");
    const data={fragments:[{id:0,question:"",exercises:[
      {catalogId:0,name:"Присед",note:"",sets:[{kg:80,reps:6,count:2}],evidence:first},
      {catalogId:choice[0],name:middle.split(" 35")[0],note:"",sets:[{kg:35,reps:12,count:3}],evidence:middle},
      {catalogId:0,name:"Молотки",note:"",sets:[{kg:10,reps:9,count:3}],evidence:last}
    ]}]};
    return Response.json({
      choices: [{ message: { content: JSON.stringify(data) } }],
    });
  });
  const draft = await client.parse(
    "Присед 80 кг 2 по 6. Потянул верхний блок 35 кг 3 по 12. Молотки 10 кг 3 по 9",
  );
  assert.equal(calls, 1);
  assert.equal(draft.metrics.requests, 1);
  assert.deepEqual(
    draft.exercises.map((e) => e.name),
    ["Приседания", "Тяга верхнего блока", "Молотковые сгибания"],
  );
  assert.deepEqual(
    draft.exercises[1].sets,
    Array(3).fill({ kg: 35, reps: 12 }),
  );
  const evidence = "Потянул верхний блок 35 кг 3 по 12";
  const short = await client.parse(
    "Присед 80 кг 2 по 6. Потянул верх. блок 35 кг 3 по 12. Молотки 10 кг 3 по 9",
  );
  assert.equal(calls, 2);
  assert.deepEqual(short.exercises.map(e=>[e.name,e.sets]), draft.exercises.map(e=>[e.name,e.sets]));
  assert.throws(
    () =>
      checkAnswer(
        {
          title: "",
          question: "",
          exercises: [
            {
              name: "Тяга",
              catalogId: candidates(evidence)[0].id,
              evidence,
              note: "",
              sets: Array(3).fill({ kg: 80, reps: 12 }),
            },
          ],
        },
        evidence,
      ),
    /roles/,
  );
});
test("Без кандидата сохраняется название из цитаты и запрещается придумывать вариант жима", () => {
  const evidence = "Сделал жим 3 по 8";
  const parse = (name: string) =>
    checkAnswer(
      {
        title: "",
        question: "",
        exercises: [
          {
            name,
            catalogId: 0,
            evidence,
            note: "",
            sets: Array(3).fill({ kg: -1, reps: 8 }),
          },
        ],
      },
      evidence,
    );
  assert.equal(parse("жим").exercises[0].name, "Жим");
  assert.throws(() => parse("Жим лёжа"));
});
test("Прошлый раз группирует только соседние веса и показывает рекорд одного реального подхода", () => {
  const e = {
    name: "Жим лёжа",
    note: "",
    sets: [{ kg: 100, reps: 5, done: false }],
  };
  const last = {
    ...workout,
    id: "last",
    exercises: [
      {
        ...e,
        name: "Жим штанги лёжа",
        sets: [
          { kg: 60, reps: 10 },
          { kg: 60, reps: 8 },
          { kg: 65.5, reps: 6 },
          { kg: 60, reps: 5 },
          { kg: 120, reps: 1, done: false },
        ],
      },
    ],
  };
  const prior = {
    ...workout,
    day: "2026-03-09",
    id: "prior",
    exercises: [
      {
        ...e,
        sets: [
          { kg: 70, reps: 4 },
          { kg: 70, reps: 6 },
        ],
      },
    ],
  };
  const other = {
    ...last,
    id: "other",
    exercises: [
      { ...e, name: "Жим лёжа узким хватом", sets: [{ kg: 140, reps: 1 }] },
    ],
  };
  const history = [other, last, prior];
  const b = benchmark(e, workout, history);
  assert.deepEqual(performanceLines(b.last), [
    "60 кг × 10 / 8",
    "65,5 кг × 6",
    "60 кг × 5",
  ]);
  assert.deepEqual(b.best, { kg: 70, reps: 6 });
  assert.equal(b.record, false);
  assert.equal(
    benchmark(
      { ...e, sets: [{ kg: 70, reps: 7, done: true }] },
      workout,
      history,
    ).record,
    true,
  );
  assert.equal(benchmark(e, last, history).last.length, 2);
  assert.equal(benchmark(e, prior, history).best, undefined);
});
test("При своём весе рекорд считается по повторам только выполненных подходов", () => {
  const e = workout.exercises[0];
  const history = [{ ...workout, id: "old", day: "2026-03-09" }];
  const b = benchmark(
    {
      ...e,
      sets: [
        { kg: null, reps: 12, done: false },
        { kg: null, reps: 9, done: true },
      ],
    },
    workout,
    history,
  );
  assert.deepEqual(performanceLines(b.last), ["8 / 7 / 6 повт."]);
  assert.equal(b.best?.reps, 9);
  assert.equal(b.record, true);
  assert.equal(benchmark(e, workout, []).record, false);
});
test("Ошибки подходов показывают место и действие без верхнего порога", () => {
  const ex = {
    name: "",
    note: "",
    sets: [{ kg: null, reps: null, done: false }],
  };
  assert.deepEqual(repsProblem(ex, 2, 0), {
    title: "Упражнение 3",
    message: "Укажи количество повторений.",
  });
  assert.match(
    repsProblem({ ...ex, sets: [{ kg: null, reps: 5 }, ...ex.sets] }, 2, 1)
      .message,
    /Подход 2.*повторений/,
  );
  const invalid = {
    ...workout,
    exercises: [
      { ...ex, name: "Жим лёжа", sets: [{ kg: 50, reps: 201, done: true }] },
    ],
  };
  const r = finishedWorkout.safeParse(invalid);
  assert.ok(!r.success);
  const p = workoutProblem(r.error, invalid);
  assert.equal(p.title, "Жим лёжа");
  assert.match(p.message, /Подход 1/);
  assert.doesNotMatch(p.message, /200/);
});
test("правка истории сохраняет подходы, дату и порядок тренировок", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "morph-edit-"));
  const app = createApp(root);
  t.after(async () => {
    await app.close();
    rmSync(root, { recursive: true });
  });
  const headers = { host: "127.0.0.1:4318", "x-morph": "1" };
  const ids = [randomUUID(), randomUUID()];
  for (const id of ids)
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/api/workouts",
          headers: { ...headers, "idempotency-key": id },
          payload: workout,
        })
      ).statusCode,
      201,
    );
  const patch = (payload: object, id = ids[0]) =>
    app.inject({
      method: "PATCH",
      url: "/api/workouts/" + id,
      headers,
      payload,
    });
  const fields = {
    title: "Спина и руки",
    duration: 3765,
    comment: "Отличная тренировка",
  };
  assert.equal((await patch(fields)).statusCode, 200);
  for (const invalid of [
    {},
    { day: "2025-01-01" },
    { exercises: [] },
    { duration: 86401 },
    { title: " " },
    { comment: "а".repeat(501) },
  ])
    assert.equal((await patch(invalid)).statusCode, 422);
  assert.equal((await patch(fields, randomUUID())).statusCode, 404);
  const list = (
    await app.inject({ method: "GET", url: "/api/workouts", headers })
  ).json();
  assert.deepEqual(
    list.map((w: { id: string }) => w.id),
    [ids[1], ids[0]],
  );
  assert.deepEqual(list[1], {
    ...workout,
    exercises: workout.exercises.map(e => ({...e, exerciseId: exerciseKey(e.name)})),
    ...fields,
    id: ids[0],
    stats: stats(workout),
  });
  assert.equal((await patch({ comment: "" })).json().comment, "");
});
import { calendarMonth, monthAt } from "../src/calendar";
test("История учитывает несколько тренировок в день и границы месяцев", () => {
  const nov = calendarMonth(
    "2026-11",
    ["2026-11-24", "2026-11-24", "2026-11-27", "2026-12-01"].map((day) => ({
      day,
    })),
  );
  assert.equal(nov.offset, 6);
  assert.equal(nov.days.length, 30);
  assert.equal(nov.caption, "3 тренировки");
  assert.equal(nov.days[23].count, 2);
  assert.equal(nov.days[24].count, 0);
  assert.equal(monthAt("2026-12", 1), "2027-01");
  assert.equal(monthAt("2027-01", -1), "2026-12");
  assert.equal(calendarMonth("2024-02", []).days.length, 29);
  assert.equal(calendarMonth("2025-02", []).days.length, 28);
});
import { DatabaseSync } from "node:sqlite";
import { buildHistory } from "../src/progress";

test("Старые JSON остаются исходными, подтверждения локальны и переживают перезапуск", async t => {
  const root = mkdtempSync(join(tmpdir(), "morph-legacy-"));
  const file = join(root, "workouts.sqlite");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE workouts (id TEXT PRIMARY KEY, day TEXT NOT NULL, payload TEXT NOT NULL)");
  const names = ["Бабочка","Peck Deck","Сведения в тренажёре","Пэк-дэк","Мой мотылёк"];
  const originals = names.map((name,i) => JSON.stringify({
    day:"2025-01-0"+(i+1), title:"Тест", duration:77, comment:"Запись",
    exercises:[{name,note:"Заметка",sets:[{kg:20,reps:10},{kg:80,reps:1,done:false}]}],
  }));
  originals.forEach(json => db.prepare("INSERT INTO workouts VALUES(?,?,?)").run(randomUUID(),JSON.parse(json).day,json));
  db.close();
  let app = createApp(root);
  t.after(async()=>{await app.close();rmSync(root,{recursive:true})});
  const headers = {host:"127.0.0.1:4318","x-morph":"1"};
  const read = async()=> (await app.inject({url:"/api/workouts",headers})).json();
  const post = (url:string,payload:object) => app.inject({url,headers,method:"POST",payload});
  const target = "mf:21";
  assert.equal(new Set(catalog.map(e=>e.id)).size,catalog.length);
  assert.notEqual(exerciseKey("Обратная бабочка"),target);
  assert.equal(buildHistory(await read()).history.size,2);
  for(const label of [...names.slice(0,4),"Сведения рук сидя"]){
    const r = (await post("/api/parse",{text:label+" 20 кг 3 по 10"})).json();
    assert.equal(r.exercises[0].name,"Сведение рук в тренажёре",label);
    assert.equal(r.exercises[0].exerciseId,target);
    assert.equal(r.metrics.requests,0);
  }
  const url="/api/aliases", label=names[4];
  assert.equal((await post(url,{label,target})).statusCode,200);
  assert.equal((await post(url,{label,target:"mf:1"})).statusCode,409);
  assert.equal((await post(url,{label:"Жим лёжа",target})).statusCode,409);
  assert.equal((await post(url,{label:"Неизвестный",target:"mf:9999"})).statusCode,409);
  await app.close();
  app = createApp(root);
  const items = await read();
  const data = buildHistory(items);
  assert.equal(data.history.size,1);
  assert.equal(data.history.get(target)?.length,5);
  assert.equal(data.history.get(target)?.reduce((n,s)=>n+(s.volume??0),0),1000);
  assert.equal(items[0].exercises[0].note,"Заметка");
  const parsed = (await post("/api/parse",{text:"мой мотылек 20 кг 3 по 10"})).json();
  assert.equal(parsed.exercises[0].name,"Сведение рук в тренажёре");
  assert.equal(parsed.metrics.requests,0);
  await app.inject({url,headers,method:"DELETE",payload:{label}});
  assert.equal(buildHistory(await read()).history.size,2);
  const check=new DatabaseSync(file,{readOnly:true});
  assert.deepEqual(check.prepare("SELECT payload FROM workouts ORDER BY day").all().map(row=>row.payload),originals);
  check.close();
});

test("GigaChat может сопоставить разговорное название без лексических кандидатов",async t=>{
  const root=mkdtempSync(join(tmpdir(),"morph-slang-"));
  t.after(()=>rmSync(root,{recursive:true}));
  writeFileSync(join(root,".env"),"GIGACHAT_CREDENTIALS=test-only");
  const name="чест флай",text=name+" 20 кг 3 по 10";
  assert.deepEqual(candidates(text),[]);
  let seen=false;
  const client=giga(root,async(url,init)=>{
    if(String(url).includes("oauth"))return Response.json({access_token:"test",expires_at:Date.now()+3600000});
    const body=JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    seen=body.catalog.some(([id,n]:[number,string])=>id===21&&n==="Сведение рук в тренажёре")&&body.fragments.length===1;
    const content=JSON.stringify({fragments:[{id:body.fragments[0].id,question:"",exercises:[{
      name:"Присед",catalogId:0,evidence:body.fragments[0].text.split(". ")[0],note:"",sets:[{kg:60,reps:6,count:2}]},{name,catalogId:21,evidence:body.fragments[0].text.split(". ")[1],note:"",sets:[{kg:20,reps:10,count:3}]
    }]}]});
    return Response.json({choices:[{message:{content}}]});
  });
  const result=await client.parse("Присед 60 кг 2 по 6. "+text);
  assert.ok(seen);
  assert.equal(result.exercises[1]?.name,"Сведение рук в тренажёре");
  assert.equal(result.exercises[1]?.suggestedAlias,name);
  assert.equal(result.metrics?.requests,1);
});

test("Демо: независимые базы, записи, синонимы, отчёты и однократное заполнение",async t=>{
  const root=mkdtempSync(join(tmpdir(),"mf-demo-"));
  let app=createApp(root);
  t.after(async()=>{await app.close();rmSync(root,{recursive:true})});
  const headers={host:"127.0.0.1:4318","x-morph":"1","idempotency-key":randomUUID()};
  const get=async(url:string)=>(await app.inject({url,headers})).json();
  const personal="/api/workouts", demo="/demo/api/workouts";
  assert.deepEqual(await get(personal),[]);
  const list=await get(demo);
  assert.equal(list.length,37);
  assert.equal(new Set(list.map((w:Saved)=>w.day)).size,37);
  const history=buildHistory(list);
  assert.equal(history.history.size,14);
  assert.ok(history.workouts.some(w=>w.entries.some(e=>e.records.length)));
  assert.equal((await get("/demo/api/analysis?period="+encodeURIComponent("3 месяца"))).count,37);
  assert.equal((await get("/api/analysis?period="+encodeURIComponent("3 месяца"))).count,0);
  for (const [url,title] of [[personal,"Личная"],[demo,"Демо"]]){
    const response=await app.inject({url,headers,method:"POST",payload:{...workout,title}});
    assert.equal(response.statusCode,201);
  }
  await app.inject({url:demo+"/"+list[0].id,headers,method:"DELETE"});
  await app.inject({url:"/demo/api/aliases",method:"POST",headers,payload:{label:"Мой жим",target:"mf:1"}});
  await app.close();
  app=createApp(root);
  assert.deepEqual(await get("/api/aliases"),[]);
  assert.equal((await get("/demo/api/aliases")).length,1);
  assert.deepEqual((await get(personal)).map((w:Saved)=>w.title),["Личная"]);
  const after=await get(demo);
  assert.equal(after.length,37);
  assert.ok(!after.some((w:Saved)=>w.id===list[0].id||w.title==="Личная"));
  assert.ok(after.some((w:Saved)=>w.title==="Демо"));
  const owners=["workouts.sqlite","demo.sqlite"].map(file=>{
    const db=new DatabaseSync(join(root,file),{readOnly:true});
    const owner=db.prepare("SELECT uid FROM diary_owner").get()?.uid;
    db.close();return owner;
  });
  assert.notEqual(owners[0],owners[1]);
});
test("Без GigaChat уточнение последнего подхода меняет повторы внутри серии", async () => {
  const result = await giga("unused", async () => { throw Error("offline"); }).parse(
    "Жим штанги — 60 кг, 3 подхода по 8, последний подход — 4 повторения очень тяжело", undefined, true);
  assert.equal(result.message, "");
  assert.deepEqual(result.exercises[0].sets.map(s => [s.kg,s.reps]), [[60,8],[60,8],[60,4]]);
  assert.match(result.exercises[0].note, /очень тяжело/);
});
test("Произвольная заметка после уточнения повторов сохраняется при сбое и при проверке ответа", async t => {
  const root = mkdtempSync(join(tmpdir(), "morph-note-"));
  t.after(() => rmSync(root, {recursive:true}));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const client = giga(root,async () => { throw new TypeError("offline"); });
  for (const note of ["очень тяжело далось", "сделал с паузой внизу"]) {
    const evidence = "Жим штанги 60 кг, 3 подхода по 10 повторений, последний подход — 4 повторения " + note;
    const result = await client.parse(evidence,undefined,true);
    assert.equal(result.message,"");
    const [row] = result.exercises;
    assert.deepEqual(row.sets.map(s=>[s.kg,s.reps]),[[60,10],[60,10],[60,4]]);
    assert.equal(row.note,"Последний подход — "+note);
    const checked = checkAnswer({title:"",question:"",exercises:[
      {name:"Жим штанги",catalogId:0,evidence,note,sets:row.sets}
    ]},evidence,[],true,true);
    assert.equal(checked.exercises[0].note,note);
  }
});
test("После заметки каждое название без чисел создаёт пустой подход", async () => {
  const client = giga("unused",async () => { throw Error("offline"); });
  for (const join of [", потом ", ". Затем ", " ", ", "]) {
    const text = "Жим штанги 60 кг 3 по 10, последний подход 4 повторения очень тяжело далось" + join + "подтягивания и отжимания на брусьях";
    const result = await client.parse(text,undefined,true);
    assert.equal(result.message,"",text);
    const [press,...rest] = result.exercises;
    assert.deepEqual(press.sets.map(s=>s.reps),[10,10,4]);
    assert.equal(press.note,"Последний подход — очень тяжело далось");
    assert.deepEqual(rest.map(e=>e.name),["Подтягивания","Отжимания на брусьях"]);
    for (const e of rest) assert.deepEqual(e.sets,[{kg:null,reps:null,done:false}]);
  }
  const mixed = await client.parse("Жим лёжа 60 кг на 8 последний подход тяжело подтягивания и отжимания присед 80 кг 3 по 6");
  assert.deepEqual(mixed.exercises.map(e=>e.name),["Жим лёжа","Подтягивания","Отжимания","Приседания"]);
  assert.equal(mixed.exercises[3].sets.length,3);
  const comparison = await client.parse("Жим лёжа 60 кг на 8, заметка сложнее чем отжимания");
  assert.equal(comparison.exercises.length,1);
  assert.match(comparison.exercises[0].note,/чем отжимания/);
});
test("Модель получает всю заметку и список, пропущенная карточка восстанавливается локально", async t => {
  const root = mkdtempSync(join(tmpdir(), "morph-boundary-"));
  t.after(() => rmSync(root, {recursive:true}));
  writeFileSync(join(root, ".env"), "GIGACHAT_CREDENTIALS=test-only");
  const first = "Жим лёжа 60 кг на 8 последний подход тяжело";
  const text = first + " потом подтягивания и отжимания";
  const sent: string[] = [];
  const client = giga(root,async (url, init) => {
    if (String(url).includes("oauth"))
      return Response.json({access_token:"test",expires_at:Date.now()+3600000});
    const body = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    sent.push(body.fragments[0].text);
    const exercises = [
      {name:"Жим лёжа", catalogId:5, evidence:first,note:"тяжело",sets:[{kg:60,reps:8,count:1}]},
      {name:"подтягивания",catalogId:25,evidence:"подтягивания",note:"",sets:[{kg:-1,reps:-1,count:1}]},
      {name:"отжимания",catalogId:14,evidence:"отжимания",note:"",sets:[{kg:-1,reps:-1,count:1}]},
    ];
    if (sent.length === 2) exercises.pop();
    const content = JSON.stringify({fragments:[{id:0,question:"",exercises}]});
    return Response.json({choices:[{message:{content}}]});
  });
  const accepted = await client.parse(text,undefined,true);
  assert.equal(accepted.mode,"GigaChat");
  assert.equal(accepted.exercises[0].name,"Жим гантелей лёжа");
  const fallback = await client.parse(text);
  assert.equal(fallback.mode,"GigaChat + локальный разбор");
  assert.deepEqual(fallback.exercises.map(e=>e.name),["Жим гантелей лёжа","Подтягивания","Отжимания"]);
  assert.deepEqual(sent,[text,text]);
});
test("GigaChat определяет структуру серии, сервер проверяет опору чисел на цитату", async t => {
  const root = mkdtempSync(join(tmpdir(),"morph-series-"));
  t.after(()=>rmSync(root,{recursive:true}));
  writeFileSync(join(root,".env"),"GIGACHAT_CREDENTIALS=test-only");
  let sets = [{kg:60,reps:10,count:3},{kg:60,reps:4,count:1}];
  const client = giga(root,async(url,init)=>{
    if(String(url).includes("oauth"))return Response.json({access_token:"test",expires_at:Date.now()+3600000});
    const body = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    const row = {catalogId:1,name:"Жим штанги",evidence:body.fragments[0].text,note:"",sets};
    const content = JSON.stringify({fragments:[{id:0,question:"",exercises:[row]}]});
    return Response.json({choices:[{message:{content}}]});
  });
  const source = "Жим штанги 60 кг, 3 подхода по 10 и дополнительные 4 повторения";
  const result = await client.parse(source,undefined,true);
  assert.equal(result.mode,"GigaChat");
  assert.deepEqual(result.exercises[0].sets.map(s=>s.reps),[10,10,10,4]);
  const offline = await giga(root,async()=>{throw Error("offline")}).parse(source);
  assert.deepEqual(offline.exercises[0].sets.map(s=>s.reps),[10,10,10,4]);
  const known = "Жим лёжа 60 кг, 3 подхода по 10, последний подход 4 повторения";
  const changed = await client.parse(known);
  assert.equal(changed.mode,"GigaChat");
  assert.deepEqual(changed.exercises[0].sets.map(s=>s.reps),[10,10,10,4]);
  sets[0].count = 2;
  const corrected = await client.parse(source);
  assert.equal(corrected.mode,"GigaChat");
  assert.deepEqual(corrected.exercises[0].sets.map(s=>s.reps),[10,10,4]);
  sets = [{kg:60,reps:10,count:1},{kg:60,reps:8,count:1}];
  const dropped = await client.parse("Жим лёжа 60 кг 10, 10, 8");
  assert.equal(dropped.mode,"Локальный разбор");
  assert.deepEqual(dropped.exercises[0].sets.map(s=>s.reps),[10,10,8]);
  for (const bad of [{kg:90,reps:4,count:1},{kg:60,reps:14,count:1},{kg:60,reps:4,count:2},{kg:60,reps:3,count:1}]) {
    sets = [{kg:60,reps:10,count:3},bad];
    const recovered = await client.parse(known);
    assert.equal(recovered.mode,"Локальный разбор");
    assert.deepEqual(recovered.exercises[0].sets.map(s=>s.reps),[10,10,4]);
  }
});
test("Приоритет модели для веса без единиц и отдельное восстановление карточки", async t => {
  const root = mkdtempSync(join(tmpdir(),"morph-mixed-"));
  t.after(() => rmSync(root,{recursive:true}));
  writeFileSync(join(root,".env"),"GIGACHAT_CREDENTIALS=test-only");
  const first = "Жим лёжа 60 кг 3 по 8";
  const second = "Присед 80 кг 2 по 6";
  const client = giga(root,async url => {
    if(String(url).includes("oauth")) return Response.json({access_token:"test",expires_at:Date.now()+3600000});
    const exercises = [
      {catalogId:1,name:"Жим лёжа",note:"",evidence:first,sets:[{kg:60,reps:8,count:3}]},
      {catalogId:0,name:"Присед",note:"",evidence:second,sets:[{kg:999,reps:6,count:2}]},
    ];
    const content = JSON.stringify({fragments:[{id:0,question:"",exercises}]});
    return Response.json({choices:[{message:{content}}]});
  });
  const mixed = await client.parse(first+". "+second);
  assert.equal(mixed.metrics?.remote,1);
  assert.equal(mixed.exercises.length,2);
  assert.equal(mixed.exercises[1].sets[0].kg,80);
  const evidence = "Тяга 45 кг на 10, затем 50 на 8 и 55 на 6";
  const sets = [{kg:45,reps:10},{kg:50,reps:8},{kg:55,reps:6}];
  const data = {title:"", question:"", exercises:[{name:"Тяга",note:"",evidence,sets}]};
  assert.equal(checkAnswer(data,evidence,[],true,true).exercises[0].sets.length,3);
  sets[1].kg = 51;
  assert.throws(() => checkAnswer(data,evidence,[],true,true));
});
test("Команда без названия продолжает последнюю серию", async () => {
  const d = await giga("unused").parse("Тяга вертикального блока — 35 кг 4 по 10. Тяга горизонтального блока 35 кг, 4 по 10. Приседания в Смите 60 кг, 3 подхода. По 8 повторений. Добавь четвёртый подход на 6 повторений.");
  assert.equal(d.message, "");
  assert.equal(d.exercises.length, 3);
  assert.deepEqual(d.exercises[2].sets.map(s=>[s.kg,s.reps]), [[60,8],[60,8],[60,8],[60,6]]);
});
test("Без названия остаётся нагрузка", async () => {
  const d = await giga("unused").parse("12 кг 3 по 8");
  assert.equal(d.message, "");
  assert.equal(d.exercises[0].name, "");
  assert.equal(d.exercises[0].sets.length, 3);
});
