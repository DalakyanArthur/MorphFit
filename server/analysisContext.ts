export const maxAnalysisFacts = 7;
import type { Saved } from "../src/domain";
import { catalog } from "../src/catalog";
import {
  buildHistory,
  daysApart,
  round,
  shift,
  windowFor,
  type Period,
  type Session,
} from "../src/progress";

const safeNames = new Set(catalog.map((e) => e.name));
const median = (xs: number[]) => {
  const a = xs.slice().sort((a, b) => a - b),
    m = Math.floor(a.length / 2);
  return round((a[m] + a[a.length - 1 - m]) / 2);
};
const pct = (a: number, b: number) => round((b / a - 1) * 100);
const date = (s: string) => s.slice(5).split("-").reverse().join(".");
const span = (a: string, b: string) => date(a) + "–" + date(b);
type Row = Session & { position: number; gap: number; weight: number };
export type Fact = {
  heading?: string;
  category: string;
  signal: string;
  confidence: string;
  text: string;
  basis: string;
};
type Candidate = Fact & { score: number; names: string[] };
const stable = (values: number[]) =>
  Math.max(...values) <= Math.min(...values) * 1.12;
// Require separation of both pairs, not just a jump on the last day.
function contrast(a: number[], b: number[], min: number) {
  if (a.length < 2 || b.length < 2) return false;
  const x = median(a),
    y = median(b);
  if (!x || Math.abs(pct(x, y)) < min) return false;
  const sign = Math.sign(y - x),
    mid = (x + y) / 2;
  return (
    a.filter((v) => (mid - v) * sign > 0).length >=
      Math.ceil(a.length * (a.length < 5 ? 0.75 : 2 / 3)) &&
    b.filter((v) => (v - mid) * sign > 0).length >=
      Math.ceil(b.length * (b.length < 5 ? 0.75 : 2 / 3))
  );
}

export function context(
  items: Saved[],
  period: Period,
  end: string,
  limit = 6,
  maxChars = 4000,
) {
  const data = buildHistory(items);
  const { start, length, prior } = windowFor(
    period,
    end,
    data.workouts[0]?.day ?? end,
  );
  const all = data.workouts.filter((w) => w.day <= end && w.entries.length);
  const now = all.filter((w) => w.day >= start);
  const days = new Set(now.map((w) => w.day)).size;
  const candidates: Candidate[] = [];

  const positions = new Map<Session, number>();
  all.forEach((w) => w.entries.forEach((s, i) => positions.set(s, i + 1)));
  function add(
    category: string,
    signal: string,
    names: string[],
    text: string,
    basis: string,
    n: number,
    magnitude: number,
    value: number,
    last = end,
    association = false,
  ) {
    const confidence = !association && n >= 6 ? "высокая" : "умеренная";
    const score =
      value +
      Math.min(3, Math.abs(magnitude) / 15) +
      Math.min(n, 12) / 6 +
      (confidence === "высокая" ? 1 : 0) -
      Math.min(2, daysApart(last, end) / 14);
    candidates.push({
      category,
      signal,
      names,
      text,
      basis,
      confidence,
      score,
    });
  }
  const rates: {
    name: string;
    rate: number;
    n: number;
    first: string;
    last: string;
  }[] = [];
  const baseline = prior
    ? all.filter((w) => w.day >= prior && w.day < start)
    : [];
  const half = Math.floor(length / 2);
  const left =
    baseline.length >= 3
      ? baseline
      : now.filter((w) => w.day < shift(start, half));
  const right =
    baseline.length >= 3
      ? now
      : now.filter((w) => w.day >= shift(end, 1 - half));
  const from = baseline.length >= 3 ? prior! : start;
  const split = baseline.length >= 3 ? start : shift(end, 1 - half);
  const boundary =
    baseline.length >= 3 ? shift(start, -1) : shift(start, half - 1);
  const windows = span(from, boundary) + " и " + span(split, end);
  const comparable = [left, right].every(
    (ws) => new Set(ws.map((w) => w.day)).size >= 3,
  );
  for (const list of data.history.values()) {
    const name = list[0].name;
    if (!safeNames.has(name)) continue;
    const body = /подтягиван|отжиман|брусь|берпи/i.test(name);
    const rows: Row[] = [];
    for (const [i, s] of list.entries()) {
      const weight = s.sets[0].kg ?? 0;
      if (
        s.day > end ||
        (!weight && !body) ||
        s.sets.some((t) => (t.kg ?? 0) !== weight) ||
        list[i - 1]?.day === s.day ||
        list[i + 1]?.day === s.day
      )
        continue;
      rows.push({
        ...s,
        weight,
        position: positions.get(s)!,
        gap: i ? daysApart(list[i - 1].day, s.day) : 0,
      });
    }
    const cur = rows.filter((s) => s.day >= start);

    const n = cur.length;
    if (n < 4) continue;
    const last = cur[n - 1].day;
    const basis = span(cur[0].day, last) + " · " + n + " тренировок";
    // Compare like-for-like sessions separately from reduced-set weeks.
    const counts = new Map<number, Row[]>();
    for (const r of cur) {
      const group = counts.get(r.sets.length) ?? [];
      group.push(r);
      counts.set(r.sets.length, group);
    }
    const common = [...counts.values()].sort((a, b) => b.length - a.length)[0];
    const previous =
      prior && n < 6
        ? rows.filter(
            (r) =>
              r.day >= prior &&
              r.day < start &&
              r.sets.length === common[0].sets.length,
          )
        : [];
    const pairs = Math.min(previous.length, common.length);
    const cross = pairs >= 3;
    if (cross && body && [...previous, ...common].every((r) => !r.weight)) {
      const a = median(previous.map((r) => r.reps)),
        b = median(common.map((r) => r.reps));
      if (
        a > 0 &&
        Math.abs(pct(a, b)) >= 10 &&
        previous.filter((r) => r.reps === a).length >= previous.length / 2 &&
        common.filter((r) => r.reps === b).length >= common.length / 2
      )
        add(
          "Повторы без указанного веса",
          b > a ? "рост" : "изменение",
          [name],
          name +
            ": при том же числе подходов количество повторений за тренировку " + (b > a ? "выросло" : "снизилось") + " с " +
            a +
            " до " +
            b +
            ".",
          windows +
            " · без указанного веса · по " +
            common[0].sets.length +
            " подх. · медианы за " +
            previous.length +
            " и " +
            common.length +
            " занятий",
          previous.length + common.length,
          Math.abs(pct(a, b)),
          6,
          last,
        );
    }
    const matched = cross ? [...previous, ...common] : common;
    if (
      matched.length >= 6 &&
      common.length >= n * 0.7 &&
      matched.every((r) => r.weight > 0)
    ) {
      const m = Math.floor(matched.length / 2);
      const early = cross ? previous : matched.slice(0, m),
        late = cross ? common : matched.slice(-m);
      const weights = (rs: Row[]) => rs.map((r) => r.weight);
      const typical = (rs: Row[]) => median(rs.map((r) => r.reps));
      const x = median(weights(early)),
        y = median(weights(late));
      const first = typical(early),
        second = typical(late);
      const support =
        (cross
          ? "Предыдущий и выбранный периоды · " + windows
          : span(matched[0].day, matched.at(-1)!.day)) +
        " · по " +
        matched[0].sets.length +
        " подх. · медианы " +
        (cross
          ? previous.length + " и " + common.length + " занятий"
          : "первых и последних " + m + " занятий");
      if (
        contrast(weights(early), weights(late), 5) &&
        y > x &&
        second >= first
      ) {
        add(
          "Вес и повторы",
          "рост",
          [name],
          name +
            ": рабочий вес вырос с " +
            x +
            " до " +
            y +
            " кг. При том же числе подходов " +
            (first === second
              ? "число повторений за занятие осталось прежним — " + first + "."
              : "сумма повторений выросла с " + first + " до " + second + "."),
          support,
          2 * m,
          pct(x, y),
          6,
          matched.at(-1)!.day,
        );
      }
      if (
        cross &&
        contrast(weights(early), weights(late), 5) &&
        y > x &&
        second < first
      ) {
        add(
          "Вес и повторы",
          "изменение",
          [name],
          name +
            ": вес вырос с " +
            x +
            " до " +
            y +
            " кг, но при том же числе подходов сумма повторений снизилась с " +
            first +
            " до " +
            second +
            ". Тоннаж за занятие — " +
            median(early.map((r) => r.volume!)) +
            " → " +
            median(late.map((r) => r.volume!)) +
            " кг.",
          support,
          matched.length,
          pct(x, y),
          6,
          last,
        );
      }
      const volumes = (rs: Row[]) => rs.map((r) => r.volume!);
      const v1 = median(volumes(early)),
        v2 = median(volumes(late));
      if (
        contrast(volumes(early), volumes(late), 12) &&
        v2 > v1 &&
        y > x &&
        second < first
      ) {
        add(
          "Компромисс нагрузки",
          "изменение",
          [name],
          name +
            ": при росте веса с " +
            x +
            " до " +
            y +
            " кг число повторений за занятие снизилось с " +
            first +
            " до " +
            second +
            ", но тоннаж вырос с " +
            v1 +
            " до " +
            v2 +
            " кг.",
          support,
          2 * m,
          pct(v1, v2),
          7,
          matched.at(-1)!.day,
        );
      }
    }
    const sets = cur[0].sets.length;
    const sameSets = cur.every((s) => s.sets.length === sets);
    const sameWeight = cur.every((s) => s.weight === cur[0].weight);
    const load = cur[0].weight
      ? cur[0].weight + " кг"
      : "без указанного отягощения";
    const reps = cur.map((s) => s.reps);
    const k = Math.floor(n / 2);
    const before = reps.slice(0, k),
      after = reps.slice(-k);
    const a = median(before),
      b = median(after);
    if (sameSets && sameWeight) {
      const details = basis + " · " + load + " · подходов за занятие: " + sets;
      if (contrast(before, after, 8) && b - a >= 2)
        add(
          "Скрытый прогресс",
          "рост",
          [name],
          name +
            " (" +
            load +
            "): за " +
            sets +
            " подх. типичный результат вырос с " +
            a +
            " до " +
            b +
            " повторений (в среднем +" +
            round((b - a) / sets) +
            " за подход).",
          details + " · медианы первых и последних " + k + " занятий",
          n,
          pct(a, b),
          9,
          last,
        );
      else if (
        n >= 5 &&
        daysApart(cur[0].day, last) >= 14 &&
        new Set(reps).size === 1 &&
        cur.every((s) => s.sets.every((t, j) => t.reps === cur[0].sets[j].reps))
      )
        add(
          "Стабильный результат",
          "внимание",
          [name],
          name +
            ": за " +
            n +
            " тренировок вес и повторы по подходам не менялись (" +
            load +
            ", " +
            a +
            " повторений за занятие).",
          details + " · одинаковые выполненные подходы",
          n,
          0,
          6,
          last,
        );
      const compare = (
        x: Row[],
        y: Row[],
        category: string,
        labels: string[],
      ) => {
        const u = x.map((s) => s.reps),
          v = y.map((s) => s.reps);
        if (
          Math.min(u.length, v.length) < 3 ||
          !contrast(u, v, 10) ||
          Math.abs(median(u) - median(v)) < 2
        )
          return;
        add(
          category,
          "связь",
          [name],
          name +
            " при одинаковой нагрузке: " +
            labels[0] +
            " — " +
            median(u) +
            " повторений за занятие, " +
            labels[1] +
            " — " +
            median(v) +
            ".",
          details +
            " · медианы, " +
            u.length +
            " и " +
            v.length +
            " наблюдений",
          u.length + v.length,
          pct(median(u), median(v)),
          8,
          last,
          true,
        );
      };
      compare(
        cur.filter((s) => s.gap > 0 && s.gap <= 3),
        cur.filter((s) => s.gap >= 4 && s.gap <= 9),
        "Интервалы",
        ["после паузы до 3 дней", "после 4–9 дней"],
      );
      compare(
        cur.filter((s) => s.position === 1),
        cur.filter((s) => s.position >= 3),
        "Порядок упражнений",
        ["первым в записи", "на третьем месте или позже"],
      );
    }
    const strength = cur.map((r) => r.estimate);
    if (strength.every((v): v is number => v !== null)) {
      const first = strength.slice(0, k),
        second = strength.slice(-k);
      const rate = pct(median(first), median(second));
      if (
        sameWeight &&
        sameSets &&
        rate >= 5 &&
        contrast(first, second, 5) &&
        !(contrast(before, after, 8) && b - a >= 2)
      )
        add(
          "Скрытый прогресс",
          "рост",
          [name],
          name +
            ": при том же весе " +
            load +
            " расчётный максимум вырос с " +
            median(first) +
            " до " +
            median(second) +
            " кг.",
          basis +
            " · по лучшему подходу, медианы первых и последних " +
            k +
            " занятий",
          n,
          rate,
          9,
          last,
        );
      if (sameSets && contrast(first, second, 5))
        rates.push({ name, rate, n, first: cur[0].day, last });
      const vol = cur.map((r) => r.volume!);
      if (
        contrast(vol.slice(0, k), vol.slice(-k), 15) &&
        ((stable(strength) && Math.abs(rate) < 3) || contrast(first, second, 5))
      ) {
        const v1 = median(vol.slice(0, k)),
          v2 = median(vol.slice(-k));
        add(
          "Объём и сила",
          "изменение",
          [name],
          name +
            ": тоннаж за тренировку " + (v2 > v1 ? "вырос" : "снизился") + " с " +
            v1 +
            " до " +
            v2 +
            " кг. " +
            (Math.abs(rate) < 3
              ? "Расчётный максимум почти не изменился."
              : "Расчётный максимум на одно повторение " +
                (rate > 0 ? "вырос" : "снизился") + " с " +
                median(first) + " до " + median(second) + " кг."),
          basis + " · медианы первых и последних " + k + " занятий",
          n,
          pct(v1, v2),
          7,
          last,
        );
      }
    }
    for (let j = 2; j < n - 1; j++) {
      if (cur[j].gap < 14 || !sameSets || !sameWeight) continue;
      const pre = reps.slice(j - 2, j),
        target = median(pre);
      if (!stable(pre) || reps[j] >= target * 0.93) continue;
      const restored = reps.findIndex(
        (v, i) => i > j && v >= target && reps[i + 1] >= target,
      );
      if (restored < 0) continue;
      add(
        "После перерыва",
        "изменение",
        [name],
        name +
          ": после паузы в " +
          cur[j].gap +
          " дней прежние " +
          target +
          " повторений вернулись на занятии №" +
          (restored - j + 1) +
          " и сохранились на следующем.",
        basis + " · " + load + " · после паузы: " + reps[j] + " повторений",
        n,
        15,
        9,
        last,
      );
    }
  }
  rates.sort((a, b) => b.rate - a.rate);
  const high = rates[0],
    low = rates.at(-1);
  if (
    high &&
    low &&
    high.rate - low.rate >= 8 &&
    Math.abs(daysApart(high.first, low.first)) <= 7 &&
    Math.abs(daysApart(high.last, low.last)) <= 7 &&
    Math.abs(high.n - low.n) <= 2
  )
    add(
      "Темп изменений",
      "изменение",
      [high.name, low.name],
      "Изменение расчётного максимума: " +
        high.name +
        " — " +
        high.rate +
        "%, " +
        low.name +
        " — " +
        low.rate +
        "%.",
      "Медианы первой и последней половин наблюдений · " +
        high.n +
        " и " +
        low.n +
        " занятий",
      Math.min(high.n, low.n),
      high.rate - low.rate,
      8,
      high.last,
    );
  if (comparable) {
    const count = (ws: typeof now, name: string) =>
      ws.filter((w) => w.entries.some((e) => e.name === name)).length;
    const names = [
      ...new Set(
        [...left, ...right].flatMap((w) => w.entries.map((s) => s.name)),
      ),
    ].filter((n) => safeNames.has(n));
    const added = names.find((n) => !count(left, n) && count(right, n) >= 3);
    const missing = names.find((n) => count(left, n) >= 3 && !count(right, n));
    if (added || missing)
      add(
        "Состав программы",
        "изменение",
        [added, missing].filter(Boolean) as string[],
        [
          added &&
            added +
              " появилось в записях второго периода (" +
              count(right, added) +
              " занятий)",
          missing &&
            missing +
              " встречалось в первом периоде (" +
              count(left, missing) +
              " занятий), во втором записей нет",
        ]
          .filter(Boolean)
          .join("; ") + ".",
        windows,
        left.length + right.length,
        15,
        5,
      );
    const groups = (ws: typeof now) =>
      ws.flatMap((w) => w.entries.map((s) => s.group));
    for (const group of new Set([...groups(left), ...groups(right)])) {
      if (group === "Прочее") continue;
      const shares = (ws: typeof now) =>
        ws.map((w) => {
          const sets = w.entries.flatMap((s) => s.sets.map(() => s.group));
          return round(
            (100 * sets.filter((g) => g === group).length) / sets.length,
          );
        });
      const a = shares(left),
        b = shares(right);
      if (
        Math.abs(median(a) - median(b)) >= 15 &&
        contrast(
          a.map((x) => x + 1),
          b.map((x) => x + 1),
          10,
        )
      )
        add(
          "Распределение нагрузки",
          "изменение",
          [],
          group +
            ": доля подходов в типичной тренировке изменилась с " +
            median(a) +
            "% до " +
            median(b) +
            "%.",
          windows +
            " · медианы по " +
            a.length +
            " и " +
            b.length +
            " занятиям",
          a.length + b.length,
          median(a) - median(b),
          5,
        );
    }
    const density = (ws: typeof now) =>
      ws.flatMap((w) =>
        w.duration &&
        w.duration >= 300 &&
        w.entries.every((e) => e.volume !== null)
          ? [
              round(
                (w.entries.reduce((n, e) => n + e.volume!, 0) * 60) /
                  w.duration,
              ),
            ]
          : [],
      );
    const d1 = density(left),
      d2 = density(right);
    const samePlan =
      names.length > 0 &&
      [...left, ...right].every((w) =>
        w.entries.every((e) => safeNames.has(e.name)),
      ) &&
      names.every((n) => count(left, n) && count(right, n));
    if (
      samePlan &&
      d1.length === left.length &&
      d2.length === right.length &&
      contrast(d1, d2, 15)
    )
      add(
        "Плотность занятий",
        "изменение",
        [],
        "При том же наборе упражнений за минуту занятия приходилось " +
          median(d1) +
          " кг в первом периоде и " +
          median(d2) +
          " кг во втором.",
        windows +
          " · медианы тоннажа за минуту, " +
          d1.length +
          " и " +
          d2.length +
          " занятий",
        d1.length + d2.length,
        pct(median(d1), median(d2)),
        6,
      );
    const active = (ws: typeof now) => new Set(ws.map((w) => w.day)).size;
    if (Math.abs(active(left) - active(right)) >= 2)
      for (const list of data.history.values()) {
        const name = list[0].name;
        if (!safeNames.has(name)) continue;
        const values = (ws: typeof now) =>
          list.filter((s) => ws.some((w) => w.entries.includes(s)));
        const x = values(left),
          y = values(right),
          both = [...x, ...y];
        if (
          Math.min(x.length, y.length) < 3 ||
          !both.every(
            (s) => s.estimate && s.sets.length === both[0].sets.length,
          )
        )
          continue;
        const u = x.map((s) => s.estimate!),
          v = y.map((s) => s.estimate!);
        if (contrast(u, v, 6))
          add(
            "Частота и результат",
            "связь",
            [name],
            "Дней с тренировками: " +
              active(left) +
              " и " +
              active(right) +
              ". В те же периоды расчётный максимум в упражнении «" +
              name +
              "» составил " +
              median(u) +
              " и " +
              median(v) +
              " кг.",
            windows + " · медианы, " + x.length + " и " + y.length + " занятий",
            both.length,
            pct(median(u), median(v)),
            7,
            end,
            true,
          );
      }
  }

  // Compare only recorded primary groups. Missing entries say nothing about preferences.
  if (days >= 6) {
    const totals = new Map<string, { sets: number; dates: Set<string> }>();
    let total = 0;
    for (const w of now) for (const entry of w.entries) {
      total += entry.sets.length;
      if (entry.group === "Прочее") continue;
      const group = totals.get(entry.group) ?? { sets: 0, dates: new Set<string>() };
      group.sets += entry.sets.length;
      group.dates.add(w.day);
      totals.set(entry.group, group);
    }
    const ranked = [...totals].sort((a,b) => b[1].sets - a[1].sets);
    if (ranked.length >= 3 && ranked[0][1].sets > ranked[1][1].sets) {
      const [leader, top] = ranked[0];
      const [other, low] = ranked[ranked.length - 1];
      if (top.dates.size >= 3) {
        const contrastGroup = top.sets >= 1.5 * low.sets && low.sets < ranked[ranked.length - 2][1].sets;
        candidates.push({
          category: "Группы мышц", signal: "распределение", names: [],
          heading: leader + " в фокусе",
          text: "Больше всего подходов пришлось на группу «" + leader + "» — " + top.sets +
            " из " + total + " (" + Math.round(100 * top.sets / total) + "%). " +
            "Она встречалась в " + top.dates.size + " из " + days + " тренировочных дней." +
            (contrastGroup ? " Для сравнения, на группу «" + other + "» пришлось " + low.sets + " подх." : ""),
          basis: "Учитываем каждый выполненный подход один раз по основной группе мышц. Дни считаем по уникальным датам.",
          confidence: "высокая", score: 15,
        });
      }
    }
  }
  const facts: Record<string, Fact> = {};
  const topics = new Set<string>(),
    selected = new Set<string>();
  const ranked = candidates.sort((a, b) => b.score - a.score);
  for (const fill of [false, true])
    for (const c of ranked) {
      if (Object.keys(facts).length >= maxAnalysisFacts) break;
      if (
        (!fill && topics.has(c.category)) ||
        (fill && !c.names.length) ||
        new Set([...selected, ...c.names]).size > limit ||
        ((fill ||
          !["Темп изменений", "Частота и результат"].includes(c.category)) &&
          c.names.some((n) => selected.has(n)))
      )
        continue;
      const { names, score, ...fact } = c;
      facts["f" + Object.keys(facts).length] = {
        ...fact,
        ...(names.length === 1 && fact.text.startsWith(names[0]) ? { heading: names[0] } : {}),
        text: fact.text.replace(/(\d)\.(\d)/g, "$1,$2"),
      };
      // Keep the strongest observations when the relay input budget is tight.
      const ids = Object.keys(facts);
      if (ids.length > 4 && JSON.stringify({period, start, end, facts}).length > Math.min(maxChars, 4000)) {
        delete facts[ids[ids.length - 1]];
        continue;
      }
      topics.add(c.category);
      names.forEach((n) => selected.add(n));
      if (topics.size === 5) break;
    }
  return {
    input: { period, start, end, facts },
    enough: days >= 2 && topics.size > 0,
    days,
    count: now.length,
  };
}
