import { catalogPattern as names, exactName, known } from "../src/catalog";
import { blank, header, localParse, workoutSchema, type Exercise } from "../src/domain";

const startsKnown = new RegExp("^(?:" + names + ")(?![а-яё])", "i");
const boundary = new RegExp(
  String.raw`(?:,\s*(?:и\s+)?|\s+и\s+)(?!(?:последн|перв|втор|трет|нет|ой|точнее|вернее|по |на |повтор|подход|с тем|с таким|вес|тяжело|легко))(?=[а-яёa-z][^,;]*\d)|(?:,\s*|\s+(?:и\s+)?)(?=(?:${names})(?![а-яё]))`,
  "gi",
);

function trusted(text: string) {
  if (/[?]|(?:^|\s)(?:или|может|кажется|вроде)(?:\s|$)/i.test(text)) return [];
  const rows = localParse(text);
  return rows.every((e) => known(e.name)) ? rows : [];
}
export type Part = { text: string; local: Exercise[]; labelOnly?: boolean };

// ASR punctuation can land between the exercise and its sets. Anchor the
// interval at a catalog name and require full coverage of the numeric part.
const exerciseStart = new RegExp(
  "(?<![а-яёa-z])(?:" + names + ")(?![а-яёa-z])(?=[\\s:,.—–-]*\\d)", "gi",
);
const pair = /(\d+(?:[.,]\d+)?)\s*(?:кг|килограмм(?:а|ов)?)\s*(?:на|[×хx*])\s*(\d+)(?:\s*(?:повторени[еяй]|раза?|повт))?(?![\dа-яё])/gi;
const separators = /^[\s,.:;—–-]*(?:и\s+)?$/i;
export function anchoredParts(text: string): Part[] | undefined {
  const body = text.trim().replace(header, "");
  const anchors = [...body.matchAll(exerciseStart)];
  if (!anchors.length || anchors[0].index !== 0 || anchors.length > 12) return;
  const parts: Part[] = [];
  for (const [i, anchor] of anchors.entries()) {
    const source = body.slice(anchor.index, anchors[i + 1]?.index ?? body.length)
      .replace(/[\s,;.!]+(?:и\s*)?$/i, "").trim();
    const label = anchor[0];
    const name = exactName(label)!;
    const tail = source.slice(label.length).replace(/^[\s:,.—–-]+/, "");
    const noteStart = tail.search(/(?:^|[\s,.;])(?:последний\s+(?:рабочий\s+)?подход|(?:на|в) последнем подходе|заметка|комментарий|тяжело|легко)(?![а-яё])/i);
    const note = noteStart < 0 ? "" : tail.slice(noteStart).replace(/^[\s,.;]+/, "");
    if (/\d|[?]|(?:вместо|пропустил|отменил)/i.test(note)) return;
    let numbers = (noteStart < 0 ? tail : tail.slice(0, noteStart)).replace(/[\s.,;]+$/, "");
    // Only inherit the unit after an explicit weight/reps pair.
    if (/^\d+(?:[.,]\d+)?\s*кг\s+на\s+\d+/i.test(numbers))
      numbers = numbers.replace(/(,\s*(?:и\s+)?|\s+и\s+)(\d+(?:[.,]\d+)?)(?=\s+на\s+\d+)/gi, "$1$2 кг");
    const sets: Exercise["sets"] = [];
    let end = 0;
    for (const m of numbers.matchAll(pair)) {
      if (!separators.test(numbers.slice(end, m.index))) return;
      sets.push({ kg: Number(m[1].replace(",", ".")), reps: Number(m[2]) });
      end = m.index! + m[0].length;
    }
    if (sets.length && end !== numbers.length) return;
    const rows = sets.length ? [{ name, sets, note }] : trusted(label + " " + numbers);
    if (rows.length !== 1 || rows[0].name !== name || (note && !sets.length && rows[0].note)) return;
    if (note) rows[0].note = note;
    if (!workoutSchema.shape.exercises.safeParse(rows).success) return;
    parts.push({text: source, local: rows});
  }
  return parts;
}
// A dictated list can end with exercise names alone. Split these before
// either the series parser or the last-set correction consumes the note.
const labels = new RegExp("(?<![а-яёa-z])(?:" + names + ")(?![а-яёa-z])", "gi");
const transition = /(?:^|[\s,.;!])(?:(?:и\s+)?(?:потом|затем|далее|дальше|после этого|следующее упражнение)\s*[:—–-]?\s*|и\s+)?$/i;
const noteMarker = /последн(?:ий|ем)\s+(?:рабочи[йм]\s+)?подход|заметка|комментарий|тяжело|легко/i;
const stripJoin = (s: string) => s.replace(transition, "").replace(/[\s,;.!]+$/, "").trim();

export function partition(text: string): Part[] {
  const hits = [...text.matchAll(labels)];
  const parts: Part[] = [];
  let start = 0;
  for (const [i, hit] of hits.entries()) {
    const end = hit.index + hit[0].length;
    const between = text.slice(end, hits[i + 1]?.index);
    if (stripJoin(between)) continue;
    const prefix = text.slice(start, hit.index);
    const before = stripJoin(prefix);
    if (before && !noteMarker.test(before) && !/\d/.test(before)) continue;
    if (/(?:^|\s)(?:как|чем|про|вместо|после|перед|не|или|пропустил|отменил|планирую|завтра|хочу|без|на)\s*$/i.test(before)) continue;
    if (before) parts.push(...partitionSeries(before));
    parts.push({text: hit[0], labelOnly: true, local: [{...blank(), name: exactName(hit[0])!}]});
    start = end;
  }
  if (!start) return partitionSeries(text);
  const rest = text.slice(start).replace(/^[\s,.;!]*(?:(?:и|потом|затем|далее|дальше|после этого)\s+)?/i, "");
  if (rest) parts.push(...partitionSeries(rest));
  return parts;
}

function partitionSeries(text: string): Part[] {
  const anchored = anchoredParts(text);
  if (anchored) return anchored;
  const all = trusted(text);
  if (all.length) return [{ text, local: all }];
  const groups: string[] = [];
  for (const sentence of text
    .trim()
    .replace(header, "")
    .split(
      /(?:\.(?!\d)|[!;\n])\s*|[,.]?\s+(?:потом|затем|далее|дальше|после этого)\s+/i,
    )) {
    const clean = sentence
      .trim()
      .replace(/^(?:потом|затем|далее|дальше|после этого)\s+/i, "");
    if (!clean) continue;
    if (
      groups.length &&
      /^(?:\d|добавь(?:те)?\s+(?:ещ[её]\s+)?(?:[а-яё\d-]+\s+)?подход(?![а-яё])|последний подход|(?:первый|второй|третий) подход|по \d|нет,|точнее )/i.test(
        clean,
      )
    ) {
      const previous = groups.pop()!;
      groups.push(previous + ". " + clean);
      continue;
    }
    if (trusted(clean).length) {
      groups.push(clean);
      continue;
    }
    let start = 0;
    for (const hit of clean.matchAll(boundary)) {
      const prefix = clean.slice(start, hit.index).trim();
      if (!/\d/.test(prefix) && !trusted(prefix).length) continue;
      if (
        !trusted(prefix).length &&
        !startsKnown.test(clean.slice(hit.index + hit[0].length))
      )
        continue;
      groups.push(prefix);
      start = hit.index + hit[0].length;
    }
    groups.push(clean.slice(start));
  }
  const result: Part[] = [];
  for (const group of groups) {
    const prev = result.at(-1)?.local.at(-1);
    if (prev && /^в следующий раз\s+/i.test(group) && !/\d/.test(group) &&
        !group.match(labels) && !startsKnown.test(group)) {
      prev.note = [prev.note, group].filter(Boolean).join(". ");
      result.at(-1)!.text += ". " + group;
      continue;
    }
    const loadOnly = group.match(/^(?:и\s+ещ[её]\s+)?([а-яёa-z -]+?)[,:—–\s]+(\d+(?:[.,]\d+)?)\s*кг\s+(?:в|на)\s+(?:одну|каждую)\s+руку$/i);
    if (loadOnly && (exactName(loadOnly[1]) || /^(?:жим|тяга|разводка|махи) гантел[а-яё]*$/i.test(loadOnly[1]))) {
      result.push({ text: group, local: [{
        name: exactName(loadOnly[1]) || loadOnly[1],
        sets: [{ kg: Number(loadOnly[2].replace(",", ".")), reps: null, done: false }],
        note: "",
      }] });
      continue;
    }
    const weights = new Set(prev?.sets.map((s) => s.kg));
    const kg = prev?.sets[0].kg;
    // Resolve an explicit reference only when all preceding sets agree.
    const fragment =
      kg != null && weights.size === 1
        ? group.replace(
            /(?:с таким же весом|с тем же весом|вес тот же)/gi,
            kg + " кг",
          )
        : group;
    const series = anchoredParts(fragment);
    if (series) result.push(...series);
    else result.push({ text: fragment, local: trusted(fragment) });
  }
  return result;
}
