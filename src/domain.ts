import {
  catalogPattern,
  expandLabels,
  exactName,
  normalizeName,
  known,
  exerciseKey,
} from "./catalog";
import { z } from "zod";
z.config({ jitless: true });
export const workoutSchema = z
  .object({
    title: z.string().trim().min(1).max(64),
    day: z.iso.date(),
    duration: z.int().min(0).max(86400).optional(),
    comment: z.string().max(500).optional(),
    exercises: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(80),
            exerciseId: z.string().max(100).optional(),
            suggestedAlias: z.string().max(80).optional(),
            noteEdited: z.boolean().optional(),
            note: z.string().trim().max(250),
            sets: z
              .array(
                z
                  .object({
                    done: z.boolean().optional(),
                    kg: z.number().min(0).max(500).nullable(),
                    reps: z.number().int().min(1).max(200).nullable(),
                  })
                  .strict()
                  .refine((s) => s.reps !== null || s.done === false),
              )
              .min(1)
              .max(20),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();
type Stored = z.infer<typeof workoutSchema>;
type Row = Stored["exercises"][number];
export type Exercise = Omit<Row, "sets"> & {
  sets: (Row["sets"][number] & { kgEdited?: boolean; repsEdited?: boolean })[];
};
export type Workout = Omit<Stored, "exercises"> & { exercises: Exercise[] };
export function forHistory(w: Workout): Stored {
  return {
    ...w,
    exercises: w.exercises.map(({ noteEdited, suggestedAlias, sets, ...row }) => ({
      ...row,
      sets: sets.map(({ kgEdited, repsEdited, ...set }) => set),
    })),
  };
}
export const finishedWorkoutFor = (currentDay: () => string) => workoutSchema.superRefine((w, ctx) => {
  if (w.day > currentDay())
    ctx.addIssue({
      code: "custom",
      path: ["day"],
      message: "Дата тренировки не может быть в будущем.",
    });
  if (!stats(w).count)
    ctx.addIssue({
      code: "custom",
      message: "Отметь хотя бы 1 выполненный подход.",
    });
});
export type Problem = { title: string; message: string };
export function repsProblem(
  ex: Exercise,
  index: number,
  setIndex: number,
): Problem {
  const title = ex.name.trim() || "Упражнение " + (index + 1);
  const value = ex.sets[setIndex]?.reps;
  const label = "Подход " + (setIndex + 1);
  if (value == null && ex.sets.every((s) => s.reps == null))
    return { title, message: "Укажи количество повторений." };
  if (value == null)
    return { title, message: label + " — укажи количество повторений." };
  return {
    title,
    message:
      label +
      (value < 1 || !Number.isInteger(value)
        ? " — введи целое число повторений больше нуля."
        : " — проверь количество повторений. Значение слишком большое."),
  };
}
export function workoutProblem(error: z.ZodError, w?: Workout): Problem {
  const issue = error.issues[0];
  const [key, i, field, j, prop] = issue.path;
  const title = "Тренировка";
  if (issue.code === "custom" && !issue.path.length)
    return { title, message: issue.message };
  if (key === "day")
    return { title, message: "Укажи дату тренировки не позднее сегодняшней." };
  if (key === "title")
    return {
      title,
      message:
        issue.code === "too_big"
          ? "Сократи название тренировки."
          : "Введи название тренировки.",
    };
  if (key === "duration")
    return { title, message: "Проверь длительность тренировки." };
  if (key === "comment")
    return { title, message: "Сократи заметку к тренировке." };
  if (key !== "exercises")
    return { title, message: "Проверь данные тренировки." };
  if (typeof i !== "number")
    return {
      title,
      message:
        issue.code === "too_big"
          ? "Раздели тренировку на части."
          : "Добавь хотя бы 1 упражнение.",
    };
  const ex = w?.exercises[i];
  const number = "Упражнение " + (i + 1);
  const label = ex?.name.trim() || number;
  if (field === "name")
    return {
      title: number,
      message:
        issue.code === "too_big"
          ? "Сократи название упражнения."
          : "Введи название упражнения.",
    };
  if (field === "note")
    return { title: label, message: "Сократи заметку к упражнению." };
  if (typeof j !== "number")
    return {
      title: label,
      message:
        issue.code === "too_big"
          ? "Сократи список подходов."
          : "Введи хотя бы 1 подход.",
    };
  if (prop === "kg")
    return {
      title: label,
      message: "Подход " + (j + 1) + " — проверь вес или оставь поле пустым.",
    };
  return ex
    ? repsProblem(ex, i, j)
    : {
        title: label,
        message: "Подход " + (j + 1) + " — проверь количество повторений.",
      };
}
export type Saved = Workout & { id: string };
export type Draft = {
  issues?: { index: number; fragment: string; reason: string }[];
  metrics?: {
    local: number;
    remote: number;
    requests: number;
    elapsedMs: number;
  };
  title: string;
  exercises: Exercise[];
  message: string;
  mode: string;
};
export const today = () => {
  const t = new Date();
  return new Date(+t - t.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
export const finishedWorkout = finishedWorkoutFor(today);
const splitPress = (s: string) =>
  s.replace(/(^|[^а-яё])(жим)л[её]жа(?![а-яё])/gi, "$1$2 лёжа");
export const canon = (s: string) =>
  splitPress(s).toLowerCase().replaceAll("ё", "е").trim().replace(/\s+/g, " ");
const digits: Record<string, number> = {
  ноль: 0,
  один: 1,
  одна: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  одиннадцать: 11,
  двенадцать: 12,
  тринадцать: 13,
  четырнадцать: 14,
  пятнадцать: 15,
  шестнадцать: 16,
  семнадцать: 17,
  восемнадцать: 18,
  девятнадцать: 19,
  двадцать: 20,
  тридцать: 30,
  сорок: 40,
  пятьдесят: 50,
  шестьдесят: 60,
  семьдесят: 70,
  восемьдесят: 80,
  девяносто: 90,
  сто: 100,
  двести: 200,
  триста: 300,
  четыреста: 400,
  пятьсот: 500,
};
// Match complete exercise labels only, without fuzzy substitutions in free text.
const speechNumber = String.raw`(?:\d|(?:${Object.keys(digits).join("|")})(?![а-яё]))`;
const speechLabel = new RegExp(
  String.raw`(?<![а-яёa-z-])(${catalogPattern})(?:([ \t]*[-–—][ \t]*)(?=${speechNumber})|(?=\s*(?:${speechNumber}|(?:первый|по|с весом|с отягощением)(?![а-яё])))|(?=(\s*(?:$|[.,:;!?]))))`,
  "gi",
);
export function tidySpeech(text: string) {
  return expandLabels(text).replace(
    speechLabel,
    (match, label, separator, ending, offset) => {
      // A standalone label must start a phrase, e.g. leave «люблю присед» intact.
      if (
        ending !== undefined &&
        !/(?:^|[.,:;!?\n])[ \t]*$/.test(text.slice(0, offset))
      )
        return match;
      const name = exactName(label);
      return name ? name + (separator ? " " : "") : match;
    },
  );
}
export function normalizeNumbers(text: string) {
  return splitPress(text).replace(/[а-яё]+(?:\s+[а-яё]+)*/gi, (phrase) => {
    const output: string[] = [];
    let value: number | undefined;
    for (const word of phrase.split(/\s+/)) {
      const n = digits[word.toLowerCase()];
      if (
        value !== undefined &&
        n !== undefined &&
        ((value >= 100 && value % 100 === 0 && n < 100) ||
          (value >= 20 && value % 10 === 0 && n < 10))
      )
        value += n;
      else {
        if (value !== undefined) output.push(String(value));
        value = n;
        if (n === undefined) output.push(word);
      }
    }
    if (value !== undefined) output.push(String(value));
    return output.join(" ");
  });
}
export const audioSeconds = 120;
export function validReps(n: number | null): n is number {
  return n !== null && Number.isInteger(n) && n >= 1 && n <= 200;
}
export const completed = (e: Exercise) =>
  e.sets.filter(
    (s): s is typeof s & { reps: number } =>
      s.done !== false && validReps(s.reps),
  );
export const planned = (exercises: Exercise[]) =>
  exercises.map((e) => ({
    ...e,
    sets: e.sets.map((s) => ({ ...s, done: false })),
  }));
export const total = (ex: Exercise) =>
  completed(ex).reduce((n, s) => n + s.reps, 0);
function volumeKg(sets: ReturnType<typeof completed>) {
  return (
    Math.round(sets.reduce((n, s) => n + s.reps * (s.kg ?? 0), 0) * 100) / 100
  );
}
export function exerciseTotals(ex: Exercise) {
  const sets = completed(ex);
  const volume = volumeKg(sets);
  // For bodyweight movements the logged external load is only part of the resistance.
  const bodyweight =
    /подтягиван|отжиман|брусь|гравитрон|выходы силой|собственн.*вес|б[её]рпи/i.test(
      ex.name,
    );
  let max = 0;
  if (!bodyweight && sets.length === ex.sets.length) {
    for (const { kg, reps } of sets) {
      if (kg === null || kg <= 0 || kg > 500 || reps > 10) continue;
      // Brzycki, https://pmc.ncbi.nlm.nih.gov/articles/PMC8471343/
      max = Math.max(max, (kg * 36) / (37 - reps));
    }
  }
  return { volume, oneRepMax: max > 0 ? Math.round(max * 10) / 10 : null };
}
export function stats(w: Workout) {
  const sets = w.exercises.flatMap(completed);
  return {
    count: sets.length,
    reps: sets.reduce((n, s) => n + s.reps, 0),
    volume: volumeKg(sets),
  };
}
export function previous(w: Workout, e: Exercise, history: Saved[]) {
  e = { ...e, sets: completed(e) };
  if (!e.sets.length) return;
  if (
    e.sets.some((s) => s.kg === null) &&
    !/^подтягивани|^отжимани/.test(canon(e.name))
  )
    return;
  for (const old of history) {
    if (old.day >= w.day) continue;
    const ex = old.exercises
      .map((p) => ({ ...p, sets: completed(p) }))
      .find(
        (p) =>
          exerciseKey(p.name) === exerciseKey(e.name) &&
          p.sets.length === e.sets.length &&
          p.sets.every((s, i) => s.kg === e.sets[i].kg),
      );
    if (ex) return { ex, day: old.day, diff: total(e) - total(ex) };
  }
}
export const blank = (): Exercise => ({
  name: "",
  sets: [{ kg: null, reps: null, done: false }],
  note: "",
});

export function prepareSpeech(raw: string) {
  const content = raw.replace(
    /(^|[.!?;\n])\s*добавь(?:те)?\s+(?:ещ[её]\s+)?упражнени[ея][,:—–-]*\s+(?=[а-яёa-z])/gi,
    "$1 ",
  );
  return tidySpeech(normalizeNumbers(content.trim()))
    .replace(/(\d+)\s+с половиной\s*(?=кг|килограмм)/gi, "$1,5 ")
    .replace(
      /(\d+(?:[.,]\d+)?)\s*(кг|килограмм(?:а|ов)?|подход(?:а|ов)?|повторени[еяй])?[\s,….—–-]+(?:нет|точнее|вернее|то есть|ой)[\s,….—–-]+(?:по\s+)?(\d+(?:[.,]\d+)?)(?:\s*(кг|килограмм(?:а|ов)?|подход(?:а|ов)?|повторени[еяй]))?/gi,
      (all, _, oldUnit, value, unit) =>
        oldUnit &&
        unit &&
        oldUnit.slice(0, 3) !== unit.slice(0, 3) &&
        !(/^(кг|килограмм)/i.test(oldUnit) && /^(кг|килограмм)/i.test(unit))
          ? all
          : value + (unit || oldUnit ? " " + (unit || oldUnit) : ""),
    );
}
export const header =
  /^(?:сегодня|тренировка)\s*:?\s+((?:спина|трицепс|бицепс|грудь|плечи|ноги|руки|пресс)(?:\s+(?:и|плюс|\+)\s+(?:спина|трицепс|бицепс|грудь|плечи|ноги|руки|пресс))?)\s*[,.:—–-]\s*/i;
export function workoutTitle(raw: string) {
  return raw
    .trim()
    .match(header)?.[1]
    .replace(/\s+(?:плюс|\+)\s+/gi, " и ")
    .replace(/^./, (x) => x.toUpperCase());
}
function orderedSets(part: string): Exercise | undefined {
  const name = part.split(/\s*[:,.]?\s*первый\s+/i)[0].trim();
  if (!known(name)) return;
  const rows = part
    .slice(name.length)
    .replace(/^[\s:,.]+/, "")
    .split(/\s*[,;.]?\s+(?=второй|третий|четв[её]ртый|пятый)/i);
  const order = ["первый", "второй", "третий", "четвертый", "пятый"];
  const sets: Exercise["sets"] = [];
  for (const [i, row] of rows.entries()) {
    const parsed = row.match(
      /^([а-яё]+)(?:\s+подход)?[\s:—–-]+(?:(\d+(?:\.\d+)?)\s*(?:кг)?\s*на\s+)?(\d+)(?:\s+повт)?$/i,
    );
    if (!parsed || canon(parsed[1]) !== order[i]) return;
    sets.push({
      kg: parsed[2] ? Number(parsed[2]) : null,
      reps: Number(parsed[3]),
    });
  }
  return { name: normalizeName(name), sets, note: "" };
}
// Each weight block must explicitly specify its own weight, sets and reps.
function weightSeries(part: string): Exercise | undefined {
  const first = part.search(/\d+(?:\.\d+)?\s*кг/i);
  if (first < 1) return;
  const name = normalizeName(part.slice(0, first));
  if (!known(name)) return;
  const blocks = part
    .slice(first)
    .split(/(?:,\s*|\s+и\s+)(?=\d+(?:\.\d+)?\s*кг)/i);
  if (blocks.length < 2) return;
  const sets: Exercise["sets"] = [];
  for (const block of blocks) {
    const m = block.match(/^(\d+(?:\.\d+)?)\s*кг\s+(\d+)\s*[×хx*]\s*(\d+)$/i);
    if (!m || Number(m[2]) < 1 || sets.length + Number(m[2]) > 20) return;
    for (let i = 0; i < Number(m[2]); i++)
      sets.push({ kg: Number(m[1]), reps: Number(m[3]) });
  }
  return { name, sets, note: "" };
}
export function localParse(raw: string): Exercise[] {
  // Keep the observation after the explicit rep count as free text.
  // A new number or sentence can start another set or exercise.
  const correction = raw.match(/[,.;\s]+последний\s+подход[\s:—–-]+(?:на\s+)?(\d+)\s*(?:повторени[еяй]|раза?|повт\.?)(?:[,\s:—–-]+([^\d.!?;\n]+?))?[.!? ]*$/i);
  if (correction) {
    const base = raw.slice(0, correction.index);
    if (/последний\s+подход/i.test(base)) return [];
    const rows = localParse(base);
    const last = rows.at(-1);
    if (!last) return [];
    last.sets[last.sets.length - 1].reps = Number(correction[1]);
    if (correction[2]?.trim()) last.note = "Последний подход — " + correction[2].trim();
    return workoutSchema.shape.exercises.safeParse(rows).success ? rows : [];
  }
  const extra = raw.match(/(?:^|[\s.,;])добавь(?:те)?\s+(?:ещ[её]\s+)?(?:(второй|третий|четв[её]ртый|пятый|шестой|\d+)(?:-?й)?\s+)?подход\s+(?:на|по)\s+(\d+)(?:\s+(?:повторени[еяй]|раза?))?[.! ]*$/i)
    ?? raw.match(/[\s,;]+(?:и\s+)?(дополнительн(?:ые|ых|о)|ещ[её]|плюс)\s+(\d+)\s+(?:повторени[еяй]|раза?)[.! ]*$/i);
  if (extra) {
    const base = raw.slice(0, extra.index).trim();
    if (!base || (base.match(/добавь/gi)?.length ?? 0) >= 20) return [];
    const rows = localParse(base);
    const last = rows.at(-1);
    if (!last) return [];
    const word = /добавь/i.test(extra[0]) ? (extra[1] ?? "").toLowerCase().replace("ё","е") : "";
    const ordinal = Number(word) || ["", "первый","второй","третий","четвертый","пятый","шестой"].indexOf(word);
    if (word && ordinal !== last.sets.length + 1) return [];
    const kg = last.sets[0].kg;
    last.sets.push({kg:last.sets.every(s => s.kg === kg) ? kg : null, reps:Number(extra[2])});
    return workoutSchema.shape.exercises.safeParse(rows).success ? rows : [];
  }
  if (/план|хочу|завтра|буду|цель|вчера|вместо|не сделал/i.test(raw)) return [];
  const s = prepareSpeech(raw.trim().replace(header, ""))
    .replace(/(\d),(\d{1,2})\s*(кг|килограмм)/gi, "$1.$2 $3")
    .replace(/килограмм(?:а|ов)?/gi, "кг")
    .replace(
      /,\s+(?=(?:(?:вертикальная|горизонтальная) тяга|тренаж[её]р на |разгибани|сгибани|жим |подъ[её]м|подтягивани|отжимани|присед|тяга |махи |выпады|скручивания))/gi,
      ";",
    )
    .replace(/[.!;]\s*(?=последний\s+подход[\s:—–-]+[а-яё])/gi, ", ")
    .replace(/\s*[—–]\s*(?=\d)/g, " ")
    .replace(/\s+по\s+(?=\d+(?:\.\d+)?\s*кг)/gi, " ")
    .replace(/кг\s+(?:на|в)\s+(?:(?:каждую|одну)\s+)?руку/gi, "кг")
    .replace(/\s+с (?:дополнительным весом|отягощением|весом)\s+(?=\d)/gi, " ")
    .replace(/[,;.]?\s+(?:потом|затем|далее)\s+/gi, ";")
    // Reverse the pair only when the speaker explicitly labels the set count.
    .replace(
      /(\d+)\s+(?:(?:на\s+)?(?:повторени[яйе]|раза?)[,\s]+(?:(?:и|на|по)\s+)?|(?:на|по)\s+)(\d+)\s+подход(?:а|ов)?(?![а-яё])/gi,
      "$2x$1",
    )
    .replace(/(подход(?:а|ов)?)\.\s*(?=по\s+\d)/gi, "$1 ")
    .replace(/кг[.,]\s*(?=\d)/gi, "кг ")
    // After an explicit weight, "3 на 8" is shorthand for three sets of eight.
    .replace(/кг\s*(\d+)\s+(?:подход(?:а|ов)?\s+)?на\s+(\d+)(?!\d|\s*кг)/gi, "кг $1x$2")
    .replace(
      /(\d+)\s*подход(?:а|ов)?[ ,]+(\d+(?:\.\d+)?)\s*кг/gi,
      "$2 кг $1 подхода",
    )
    .replace(/(\d+)\s*подход(?:а|ов)?\s+по\s+/gi, "$1x")
    .replace(/(\d+)\s*(?:повторени[яйе]|раза?)(?![а-яё])/gi, "$1 повт")
    .replace(/[,.:]?\s*подход(?:а|ов)?\s+по\s+/gi, "x")
    .replace(/\s+по\s+/gi, "x")
    .replace(
      /кг\s+(\d+(?:\s+\d+){1,19})(?=\s*(?:$|[.;\n]))/gi,
      (_, list) => "кг " + list.split(/\s+/).join(", "),
    )

    .replace(/[.!]+$/, "")
    .trim();
  const items: Exercise[] = [];
  for (const part of s
    .split(/(?:[;\n]+|\.\s+)/)
    .map((x) => x.trim())
    .filter(Boolean)) {
    const ordered = weightSeries(part) ?? orderedSets(part);
    if (ordered) {
      items.push(ordered);
      continue;
    }
    // A stated count disambiguates a dictated list of reps from weight and reps.
    const normalized = part
      .replace(
        /^((?:подтягивани|отжимани|скручивани)[а-яё -]*?)[,: ]+(\d+(?:\s+\d+){1,19})$/i,
        (_, name, list) => name + " " + list.split(/\s+/).join(", "),
      )
      .replace(
        /^тренировка[\s,:–-]+(?:(?:спина|трицепс|бицепс|грудь|плечи|ноги|и)[\s,:–-]+)*(?=подтягиван|отжиман|скручиван)/i,
        "",
      )
      .replace(
        /(\d+)\s+подход(?:а|ов)?[\s,:–-]+(\d+(?:(?:[\s,]+(?:и\s+)?)\d+)*)(?=$|[, ]+(?:последн|тяжело|легко))/i,
        (all, count, list) => {
          const values = list.match(/\d+/g);
          return values?.length === Number(count) ? values.join(", ") : all;
        },
      );
    const partial = normalized.match(
      /^([а-яёa-z -]{2,70}?)(?:[ :,]+(\d+(?:\.\d+)?)\s*кг)?(?:[ :,]+(\d+)\s*подход(?:а|ов)?)?$/i,
    );
    if (partial) {
      const [, label, weight, count] = partial;
      const name = normalizeName(label);
      if (
        (!known(name) &&
          !/^(?:жим|тяга|присед|сгибан|подтягиван|отжиман|разгибан|подъ[её]м|выпад|скручиван|махи|гиперэкстенз)/i.test(
            name,
          )) ||
        /(?:подход|повтор|килограмм|повт$)/i.test(name)
      )
        return [];
      const length = count ? Number(count) : 1;
      if (length < 1 || length > 20) return [];
      items.push({
        name,
        note: "",
        sets: Array.from({ length }, () => ({
          kg: weight ? Number(weight) : null,
          reps: null,
          done: false,
        })),
      });
      continue;
    }
    const match = normalized
      .replace(/\s+повт(?=$|[, ])/gi, "")
      .match(
        /^([а-яёa-z -]{2,70}?)\s*[: ,]*\s*(?:(\d+(?:\.\d+)?)\s*кг\s*)?(\d+\s*[×xх*]\s*\d+|\d+(?:(?:\s*,\s*|\s+и\s+)\d+)*)(?:[, ]+\s*(последн[а-яё :—–-]+|тяжело|легко))?$/i,
      );
    if (!match) return [];
    const [, label, weight, scheme, note] = match;
    const name = normalizeName(label);
    if (
      !known(name) &&
      !/жим|тяга|присед|сгибан|подтягиван|отжиман|разгибан|подъ[её]м|выпад|планка|скручиван|махи|гиперэкстенз/i.test(
        name,
      )
    )
      return [];
    const kg = weight ? Number(weight) : null;
    if (
      kg === null &&
      /^\d+$/.test(scheme) &&
      !/повт/i.test(normalized) &&
      !/подтягиван|отжиман|скручиван/i.test(name)
    )
      return [];
    let reps = scheme.match(/\d+/g)!.map(Number);
    if (/[×xх*]/.test(scheme)) {
      if (reps[0] > 20 || reps[0] < 1) return [];
      reps = Array(reps[0]).fill(reps[1]);
    }
    items.push({
      name,
      sets: reps.map((r) => ({ kg, reps: r })),
      note: note || "",
    });
  }
  return workoutSchema.shape.exercises.safeParse(items).success ? items : [];
}
export function revisedExercises(current: Exercise[], parsed: Exercise[]) {
  const remaining = [...current];
  return planned(parsed).map((e) => {
    const i = remaining.findIndex(
      (old) => exerciseKey(old.name) === exerciseKey(e.name),
    );
    if (i < 0) return e;
    const [old] = remaining.splice(i, 1);
    return {
      ...e,
      note: old.noteEdited ? old.note : e.note,
      ...(old.noteEdited ? { noteEdited: true } : {}),
      sets: e.sets.map((set, j) => {
        const prior = old.sets[j];
        const reps = prior?.repsEdited ? prior.reps : set.reps;
        return {
          ...set,
          ...(prior?.kgEdited ? { kg: prior.kg, kgEdited: true } : {}),
          ...(prior?.repsEdited ? { reps, repsEdited: true } : {}),
          done: validReps(reps) && prior?.done === true,
        };
      }),
    };
  });
}
export function revisionConflict(current: Exercise[], parsed: Exercise[]) {
  const remaining = [...parsed];
  for (const old of current) {
    const i = remaining.findIndex(
      (e) => exerciseKey(e.name) === exerciseKey(old.name),
    );
    if (i < 0) {
      if (
        old.name.trim() ||
        old.note ||
        old.sets.some((s) => s.kg != null || s.reps != null)
      )
        return (
          "В новой записи нет упражнения «" +
          (old.name || "Без названия") +
          "». При замене его подходы и заметка будут удалены."
        );
      continue;
    }
    const [next] = remaining.splice(i, 1);
    const lost = old.sets.findIndex(
      (s, j) => s.done && !s.repsEdited && next.sets[j]?.reps === null,
    );
    if (lost >= 0)
      return (
        old.name +
        ", подход " +
        (lost + 1) +
        " — в новой записи нет повторов. При замене отметка о выполнении исчезнет."
      );
    if (
      next.sets.length < old.sets.length ||
      (next.sets.length !== old.sets.length &&
        old.sets.some((s) => s.done || s.kgEdited || s.repsEdited))
    )
      return (
        old.name +
        " — число подходов изменилось с " +
        old.sets.length +
        " до " +
        next.sets.length +
        ". При замене отметки и правки сохранятся по номеру подхода, лишние строки удалятся."
      );
  }
  return "";
}

type Performance = ReturnType<typeof completed>[number];
function better(a: Performance, b: Performance) {
  const diff = (a.kg ?? 0) - (b.kg ?? 0);
  return diff > 0 || (diff === 0 && a.reps > b.reps);
}
export function bestSet(sets: Performance[]) {
  return sets.reduce<Performance | undefined>(
    (best, s) => (!best || better(s, best) ? s : best),
    undefined,
  );
}
// /api/workouts sorts by date and insertion order, newest first.
export function earlierWorkouts(w: Workout, items: Saved[]) {
  const position = "id" in w ? items.findIndex((x) => x.id === w.id) : -1;
  return items.filter(
    (item, i) =>
      item.day < w.day ||
      (item.day === w.day && (!("id" in w) || (position >= 0 && i > position))),
  );
}
export function benchmark(e: Exercise, w: Workout, items: Saved[]) {
  const key = exerciseKey(e.name);
  const last: Performance[] = [];
  let best: Performance | undefined;
  for (const item of earlierWorkouts(w, items)) {
    const rows = item.exercises
      .filter((x) => key && exerciseKey(x.name) === key)
      .flatMap(completed);
    if (!last.length) last.push(...rows);
    const candidate = bestSet(rows);
    if (candidate && (!best || better(candidate, best))) best = candidate;
  }
  const current = bestSet(completed(e));
  const record = !!(best && current && better(current, best));
  return { last, best: record ? current : best, record };
}
export function performanceLines(sets: Performance[]) {
  const groups: { kg: number | null; reps: number[] }[] = [];
  for (const s of sets) {
    const prior = groups.at(-1);
    if (prior && prior.kg === s.kg) prior.reps.push(s.reps);
    else groups.push({ kg: s.kg, reps: [s.reps] });
  }
  return groups.map(({ kg, reps }) =>
    kg == null || kg === 0
      ? reps.join(" / ") + " повт."
      : String(kg).replace(".", ",") + " кг × " + reps.join(" / "),
  );
}
