import { catalogPattern as names, known } from "../src/catalog";
import { header, localParse, type Exercise } from "../src/domain";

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
export type Part = { text: string; local: Exercise[] };
export function partition(text: string): Part[] {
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
      /^(?:\d|последний подход|(?:первый|второй|третий) подход|по \d|нет,|точнее )/i.test(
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
    result.push({ text: fragment, local: trusted(fragment) });
  }
  return result;
}
