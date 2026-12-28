import { test } from "node:test";
import assert from "node:assert/strict";
import { type Saved } from "../src/domain";
import {
  buildHistory,
  summary,
  windowFor,
  breakdown,
  exerciseSeries,
  bins,
  delta,
  insights,
} from "../src/progress";
import { exerciseKey } from "../src/catalog";
const month = windowFor("Месяц", "2026-03-10", "2026-01-02");
const bench = exerciseKey("Жим лёжа");
function workout(
  day: string,
  kg: number | null,
  reps: number,
  id = day,
): Saved {
  return {
    day,
    id,
    title: "Грудь",
    duration: 1800,
    exercises: [{ name: "Жим лёжа", note: "", sets: [{ kg, reps }] }],
  };
}
test("Прогресс: границы текущего месяца и сравнение равных промежутков", () => {
  assert.equal(month.start, "2026-03-01");
  assert.equal(month.prior, "2026-02-19");
  assert.equal(windowFor("Неделя", "2024-03-02", "").start, "2024-02-25");
  assert.equal(windowFor("Всё время", "2026-03-10", "2026-01-02").prior, null);
  const data = buildHistory([
    workout("2026-03-10", 60, 10),
    workout("2026-03-01", 60, 10),
    workout("2026-02-19", 80, 10),
    workout("2026-02-18", 70, 8),
  ]);
  const result = summary(data, month, "volume", "Всё тело");
  assert.equal(result.value, 1200);
  assert.deepEqual(result.change, { value: 400, pct: 50 });
  assert.deepEqual(
    bins(result.current, month).map((b) => b.value),
    [600, null, null, null, null, null, null, null, null, 600],
  );
  assert.equal(delta(50, 0)?.pct, null);
  assert.equal(delta(50, null), null);
});
test("Прогресс: синонимы, пропуски и рабочий вес по частоте подходов", () => {
  const w = workout("2026-03-02", 50, 6);
  w.exercises.push({
    name: "Жим штанги лежа",
    note: "",
    sets: [
      { kg: 50, reps: 5 },
      { kg: 80, reps: 2 },
      { kg: 100, reps: 3, done: false },
      { kg: 105, reps: null },
    ],
  });
  const data = buildHistory([w]);
  const rows = data.history.get(bench)!;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].working, 50);
  assert.equal(rows[0].max, 80);
  assert.equal(rows[0].estimate, 82.3);
  assert.equal(rows[0].volume, 710);
  assert.equal(exerciseSeries(rows, month, "reps", 50)[0].value, 6);
  assert.equal(exerciseSeries(rows, month, "reps", 65)[0].value, null);
  assert.equal(summary(data, month, "sets", "Грудь").value, 3);
  assert.equal(summary(data, month, "reps", "Грудь").value, 13);
  assert.equal(summary(data, month, "sessions", "Грудь").value, 1);
  w.exercises[1].sets.push({ kg: 80, reps: 1 });
  assert.equal(buildHistory([w]).history.get(bench)![0].working, 80);
});
test("Прогресс: порядок в один день, разные виды рекордов и равные результаты", () => {
  const data = buildHistory([
    workout("2026-03-01", 70, 9, "4"),
    workout("2026-03-01", 70, 9, "3"),
    workout("2026-03-01", 70, 8, "2"),
    workout("2026-02-28", 60, 8, "1"),
  ]);
  const rows = data.history.get(bench)!;
  assert.equal(rows[0].records.length, 0);
  assert.deepEqual(
    rows[1].records.map((r) => r.kind),
    ["max", "estimate", "volume"],
  );
  assert.deepEqual(
    rows[2].records.map((r) => r.kind),
    ["estimate", "volume", "reps"],
  );
  assert.equal(rows[2].records.at(-1)?.before, 8);
  assert.equal(rows[3].records.length, 0);
  assert.equal(summary(data, month, "records", "Грудь").value, 6);
});
test("Прогресс: без веса, с отягощением и неизвестные упражнения", () => {
  const w = workout("2026-03-07", null, 9);
  w.exercises[0].name = "Подтягивания";
  w.exercises.push({
    name: "Моё упражнение",
    note: "",
    sets: [{ kg: null, reps: 5 }],
  });
  const x = workout("2026-03-08", 10, 8);
  x.exercises[0].name = "Подтягивания";
  x.exercises[0].sets.push({ kg: null, reps: 10 });
  const data = buildHistory([x, w]);
  const rows = data.history.get(exerciseKey("Подтягивания"))!;
  assert.equal(rows[0].volume, null);
  assert.equal(rows[1].estimate, null);
  assert.equal(rows[1].volume, 80);
  assert.equal(rows[1].records[0].kind, "reps");
  const groups = breakdown(data, month);
  assert.deepEqual(
    groups.map((r) => [r.group, r.share, r.count]),
    [
      ["Спина", 75, 2],
      ["Прочее", 25, 1],
    ],
  );
  assert.equal(summary(data, month, "sets", "Руки").value, null);
  assert.equal(summary(data, month, "duration", "Спина").value, 3600);
});
test("Прогресс: пересчёт после изменения, удаления, пропущенная длительность", () => {
  const a = workout("2026-03-01", 65, 6),
    b = workout("2026-03-02", 70, 6);
  delete a.duration;
  const current = buildHistory([b, a]);
  assert.equal(
    summary(current, month, "duration", "Всё тело").incomplete,
    true,
  );
  a.duration = 800;
  const changed = buildHistory([b, a]);
  assert.equal(summary(changed, month, "duration", "Всё тело").value, 2600);
  assert.equal(summary(changed, month, "volume", "Грудь").value, 810);
  const after = buildHistory([b]);
  assert.equal(summary(after, month, "volume", "Грудь").value, 420);
  assert.equal(summary(after, month, "records", "Всё тело").value, 0);
  assert.equal(insights(after, month, []).length, 2);
  assert.deepEqual(insights(buildHistory([]), month, []), []);
});
