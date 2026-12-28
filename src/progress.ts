import { bestSet, completed, exerciseTotals, type Saved } from "./domain";
import { exerciseKey, exactName } from "./catalog";
import { muscleOf, muscles } from "./muscles";
export const periods = [
  "Неделя",
  "Месяц",
  "3 месяца",
  "Год",
  "Всё время",
] as const;
export type Period = (typeof periods)[number];
export const metrics = {
  volume: "Общий тоннаж",
  sets: "Подходы",
  reps: "Повторения",
  duration: "Длительность",
  sessions: "Тренировки",
  records: "Рекорды",
};
export type Metric = keyof typeof metrics;
export const exerciseMetrics = {
  working: "Рабочий вес",
  max: "Максимальный вес",
  reps: "Повторения",
  volume: "Тоннаж упражнения",
  estimate: "Расчётный 1ПМ",
};
export type Mode = keyof typeof exerciseMetrics;
export const recordNames = {
  max: "Максимальный вес",
  reps: "Повторения",
  estimate: "Расчётный 1ПМ",
  volume: "Тоннаж за тренировку",
};
type Kind = keyof typeof recordNames;
export type Achievement = {
  kind: Kind;
  name: string;
  day: string;
  value: number;
  before: number;
  kg?: number | null;
};
const ms = 86400000;
export const daysApart = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / ms);
export const shift = (d: string, n: number) =>
  new Date(Date.parse(d) + n * ms).toISOString().slice(0, 10);
export const round = (n: number) => Math.round(n * 100) / 100;
export function windowFor(period: Period, end: string, first: string) {
  const start =
    period === "Всё время"
      ? first
      : period === "Месяц"
        ? end.slice(0, 7) + "-01"
        : shift(
            end,
            1 - (period === "Неделя" ? 7 : period === "Год" ? 365 : 90),
          );
  const length = daysApart(start, end) + 1;
  return {
    start,
    end,
    length,
    prior: period === "Всё время" ? null : shift(start, -length),
  };
}
type Range = ReturnType<typeof windowFor>;
export function delta(now: number | null, prior: number | null) {
  if (now === null || prior === null) return null;
  return {
    value: round(now - prior),
    pct: prior === 0 ? null : round(((now - prior) * 100) / prior),
  };
}
type Sets = ReturnType<typeof completed>;
function session(name: string, day: string, sets: Sets) {
  const byWeight = new Map<number | null, number>();
  const freq = new Map<number, number>();
  let reps = 0;
  for (const set of sets) {
    const kg = set.kg || null;
    reps += set.reps;
    byWeight.set(kg, Math.max(byWeight.get(kg) ?? 0, set.reps));
    if (kg !== null) freq.set(kg, (freq.get(kg) ?? 0) + 1);
  }
  const weights = [...freq.keys()].sort((a, b) => b - a);
  const working = weights.reduce<number | null>(
    (best, w) => (best === null || freq.get(w)! > freq.get(best)! ? w : best),
    null,
  );
  const { volume, oneRepMax } = exerciseTotals({ name, sets, note: "" });
  return {
    name,
    day,
    sets,
    group: muscleOf(name),
    working,
    max: weights.at(0) ?? null,
    byWeight,
    reps,
    volume: weights.length ? volume : null,
    estimate: oneRepMax,
    records: [] as Achievement[],
  };
}
export type Session = ReturnType<typeof session>;
export function buildHistory(items: Saved[]) {
  const history = new Map<string, Session[]>();
  const highs = new Map<string, number>();
  // Reverse API order first to keep insertion order on the same day.
  const workouts = items
    .slice()
    .reverse()
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((w) => {
      const merged = new Map<string, Session["sets"]>();
      for (const e of w.exercises) {
        const key = e.exerciseId ?? exerciseKey(e.name);
        const rows = merged.get(key) ?? [];
        rows.push(...completed(e));
        if (rows.length) merged.set(key, rows);
      }
      const entries: Session[] = [];
      for (const [key, sets] of merged) {
        const label = w.exercises.find(e => (e.exerciseId ?? exerciseKey(e.name)) === key)!.name;
        const name = exactName(label) ?? label.trim();
        const s = session(name, w.day, sets);
        const list = history.get(key) ?? [];
        list.push(s);
        history.set(key, list);
        entries.push(s);
        function check(kind: Kind, value: number | null, kg?: number | null) {
          if (value === null) return;
          const id = JSON.stringify([key, kind, kg]);
          const before = highs.get(id);
          if (before !== undefined && value <= before) return;
          if (before !== undefined)
            s.records.push({ kind, name, day: w.day, value, before, kg });
          highs.set(id, value);
        }
        check("max", s.max);
        check("estimate", s.estimate);
        check("volume", s.volume);
        for (const [kg, count] of s.byWeight) check("reps", count, kg);
      }
      return { day: w.day, duration: w.duration, entries };
    });
  return { workouts, history };
}
export type HistoryData = ReturnType<typeof buildHistory>;
export type Point = { day: string; end?: string; value: number | null };
function sum(points: Point[]) {
  let result: number | null = null;
  for (const p of points)
    if (p.value !== null) result = (result ?? 0) + p.value;
  return result === null ? null : round(result);
}
export function summary(
  data: HistoryData,
  range: Range,
  metric: Metric,
  group: string,
) {
  const current: Point[] = [],
    previous: Point[] = [];
  let incomplete = false;
  for (const w of data.workouts) {
    if (w.day > range.end || w.day < (range.prior ?? range.start)) continue;
    const target = w.day >= range.start ? current : previous;
    if (metric === "duration") {
      if (w.duration === undefined) incomplete = true;
      target.push({ day: w.day, value: w.duration ?? null });
      continue;
    }
    const list = w.entries.filter(
      (s) => group === "Всё тело" || s.group === group,
    );
    if (!list.length) continue;
    const value =
      metric === "sessions"
        ? 1
        : metric === "volume"
          ? sum(list.map((s) => ({ day: s.day, value: s.volume })))
          : list.reduce(
              (v, s) =>
                v +
                (metric === "sets"
                  ? s.sets.length
                  : metric === "records"
                    ? s.records.length
                    : s.reps),
              0,
            );
    target.push({ day: w.day, value });
  }
  const value = sum(current);
  return {
    current,
    value,
    incomplete,
    change: incomplete ? null : delta(value, sum(previous)),
  };
}
export function breakdown(data: HistoryData, range: Range) {
  const rows = new Map(
    [...muscles, "Прочее"].map((group) => [
      group,
      { group, sets: 0, count: 0, volume: null as number | null, previous: 0 },
    ]),
  );
  let total = 0,
    hasPrevious = false;
  for (const w of data.workouts) {
    if (w.day > range.end || w.day < (range.prior ?? range.start)) continue;
    const seen = new Set<string>();
    for (const entry of w.entries) {
      const row = rows.get(entry.group)!;
      if (w.day < range.start) {
        row.previous += entry.sets.length;
        hasPrevious = true;
        continue;
      }
      total += entry.sets.length;
      row.sets += entry.sets.length;
      if (!seen.has(entry.group)) row.count++;
      seen.add(entry.group);
      if (entry.volume !== null)
        row.volume = round((row.volume ?? 0) + entry.volume);
    }
  }
  if (!total) return [];
  return [...rows.values()]
    .filter((r) => r.sets || r.previous)
    .sort((a, b) => b.sets - a.sets)
    .map((r) => ({
      ...r,
      share: (r.sets * 100) / total,
      change: hasPrevious ? delta(r.sets, r.previous) : null,
    }));
}
// Sums use calendar bins. A missing bin remains empty. Exercise points are individual sessions.
export function bins(points: Point[], range: Range) {
  const step = range.length <= 31 ? 1 : range.length <= 100 ? 7 : 0;
  const months = range.length <= 380 ? 1 : Math.ceil(range.length / 730);
  const slots: Point[] = [];
  let i = 0;
  for (let day = range.start; day <= range.end; ) {
    const d = new Date(day);
    d.setUTCMonth(d.getUTCMonth() + months, 1);
    const next = step ? shift(day, step) : d.toISOString().slice(0, 10);
    const start = i;
    while (i < points.length && points[i].day < next) i++;
    slots.push({
      day,
      end: next > range.end ? range.end : shift(next, -1),
      value: sum(points.slice(start, i)),
    });
    day = next;
  }
  return slots;
}
export function exerciseSeries(
  rows: Session[],
  range: Range,
  mode: Mode,
  kg: number | null,
) {
  return rows
    .filter((s) => s.day >= range.start && s.day <= range.end)
    .map((s) => ({
      day: s.day,
      value: mode === "reps" ? (s.byWeight.get(kg) ?? null) : s[mode],
    }));
}
export function exerciseSummary(
  rows: Session[],
  range: Range,
  mode: Mode,
  kg: number | null,
) {
  const points = exerciseSeries(rows, range, mode, kg);
  const work = (
    mode === "working" ? points : exerciseSeries(rows, range, "working", null)
  ).filter((p) => p.value !== null);
  const max = (values: (number | null | undefined)[]) =>
    values.reduce<number | null>(
      (a, v) => (v == null ? a : a === null ? v : Math.max(a, v)),
      null,
    );
  return {
    points,
    latest: points.filter((p) => p.value !== null).at(-1),
    best: bestSet(rows.flatMap((r) => r.sets))!,
    maxReps: max(rows.map((r) => r.byWeight.get(kg))),
    estimate: max(rows.map((r) => r.estimate)),
    record: rows.flatMap((r) => r.records).at(-1),
    change: work.length >= 2 ? delta(work.at(-1)!.value, work[0].value) : null,
  };
}
export function insights(
  data: HistoryData,
  range: Range,
  awards: Achievement[],
) {
  const facts: string[] = [];
  const recent = data.workouts.filter(
    (w) => w.day >= range.start && w.day <= range.end,
  );
  if (!recent.length) return [];
  if (awards.length)
    facts.push(
      "Личных рекордов за период — " +
        awards.length +
        ". Последний — «" +
        awards[0].name +
        "».",
    );
  let strongest = "",
    size = 0,
    repeat = "",
    absence = "";
  for (const rows of data.history.values()) {
    const available = rows.filter((s) => s.day <= range.end);
    const last = available.at(-1);
    if (!last) continue;
    const gap = daysApart(last.day, range.end);
    if (!absence && gap >= 14 && available.length >= 2)
      absence =
        "«" + last.name + "» — дней с последней тренировки: " + gap + ".";
    const slice = available.filter((s) => s.day >= range.start);
    const a = slice[0]?.working,
      b = last.working;
    if (a != null && b != null && Math.abs(b - a) > size) {
      size = Math.abs(b - a);
      strongest =
        "«" +
        last.name +
        "» — рабочий вес " +
        (b > a ? "вырос" : "снизился") +
        " с " +
        a +
        " до " +
        b +
        " кг.";
    }
    if (
      !repeat &&
      slice.length >= 3 &&
      b !== null &&
      slice.slice(-3).every((s) => s.working === b)
    )
      repeat =
        "«" +
        last.name +
        "» — рабочий вес " +
        b +
        " кг на трёх последних тренировках.";
  }
  const change = summary(data, range, "volume", "Всё тело").change;
  const frequency = summary(data, range, "sessions", "Всё тело");
  if (strongest) facts.push(strongest);
  if (change?.pct)
    facts.push(
      "Общий тоннаж " +
        (change.pct > 0 ? "вырос" : "снизился") +
        " на " +
        Math.abs(change.pct).toLocaleString("ru-RU") +
        "% к предыдущему периоду.",
    );
  if (frequency.change?.value)
    facts.push(
      "За период тренировок " +
        (frequency.change.value > 0 ? "больше" : "меньше") +
        " на " +
        Math.abs(frequency.change.value) +
        ", чем за предыдущий.",
    );
  else facts.push("Тренировок за период — " + recent.length + ".");
  if (repeat) facts.push(repeat);
  if (absence) facts.push(absence);
  if (facts.length < 2)
    facts.push(
      "Выполнено подходов — " +
        (summary(data, range, "sets", "Всё тело").value ?? 0) +
        ".",
    );
  return facts.slice(0, 4);
}
