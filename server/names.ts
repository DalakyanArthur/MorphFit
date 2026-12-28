import { catalog } from "../src/catalog";
import { canon } from "../src/domain";

// Retrieval only. No ranking score can select an exercise without the model.
const forms: [RegExp, string][] = [
  [/^(подтян|подтяг)/, "подтяг"],
  [/^(отжима|отжал|отожм)/, "отжим"],
  [/^(пожал|жал|жим|выжал|выжима|жму|пожму)/, "жим"],
  [/^(потян|тяну|тяга|тяги|тяге|тягу|тягой)/, "тяга"],
  [/^(присе|присел|приседа|присяд)/, "присед"],
  [/^(развел|развод|развед)/, "развед"],
  [/^(свел|свод|свед)/, "свед"],
  [/^(разогнул|разгиб)/, "разгиб"],
  [/^(согнул|сгиб)/, "сгиб"],
  [/^(подним|подня|подъем)/, "подъем"],
  [/^(мах|помах)/, "мах"],
  [/^(гантел)/, "гантель"],
  [/^(штанг)/, "штанга"],
  [/^(узк|узен)/, "узкий"],
  [/^широк/, "широкий"],
  [/^обратн/, "обратный"],
  [/^нейтральн/, "нейтральный"],
  [/^верх(?:н|$)/, "верхний"],
  [/^ниж(?:н|$)/, "нижний"],
  [/^гориз(?:онтальн|$)/, "горизонтальный"],
  [/^верт(?:икальн|$)/, "вертикальный"],
  [/^наклонн/, "наклонная"],
  [/^наклон/, "наклон"],
  [/^леж/, "лежа"],
  [/^сид/, "сидя"],
  [/^стоя/, "стоя"],
  [/^груд/, "грудь"],
  [/^брус/, "брусья"],
  [/^молот/, "молотки"],
  [/^француз/, "французский"],
  [/^румын/, "румынская"],
  [/^кроссовер/, "кроссовер"],
  [/^смит/, "смит"],
  [/^блок/, "блок"],
  [/^гир(?:я|ю|ей|и|ь|ями|ям|е|ях)$/, "гиря"],
  [/^кольц/, "кольца"],
  [/^гравитрон/, "гравитрон"],
  [/^канат/, "канат"],
  [/^турник/, "турник"],
  [/^хват/, "хват"],
];
function features(s: string) {
  const words = canon(s).match(/[а-яa-z]{3,}/g) ?? [];
  return new Set(
    words.map(
      (w) =>
        forms.find(([rx]) => rx.test(w))?.[1] ??
        w.replace(
          /(?:иями|ами|ями|ах|ях|ов|ый|ой|ом|ем|ий|ая|яя|ые|ие|ию|ия|ую|им|ым|а|я|е|и|ы|у|ю)$/,
          "",
        ),
    ),
  );
}
// Preserve explicit distinctions. The flat barbell press has a short canonical name.
const distinctions = new Set(
  "узкий широкий нейтральный обратный гантель штанга сидя лежа стоя наклон наклонная верхний нижний вертикальный горизонтальный брусья смит кроссовер французский румынская грудь гиря кольца гравитрон канат".split(
    " ",
  ),
);
const index = catalog.map(({ id, name, aliases }) => ({
  id,
  name,
  variants: [name, ...aliases].map(features),
}));
function compatible(words: Set<string>, variant: Set<string>) {
  for (const tag of distinctions) {
    if (words.has(tag) !== variant.has(tag)) return false;
  }
  return true;
}
// A paraphrase may have no literal verb in common with the dictionary.
// Accept an inferred movement only with two independent matching attributes.
const movements = new Set(
  "жим тяга присед подтяг отжим сгиб разгиб мах подъем свед развед".split(" "),
);
function grounded(words: Set<string>, variant: Set<string>) {
  if (!compatible(words, variant)) return false;
  const missing = [...variant].filter((w) => w !== "хват" && !words.has(w));
  if (!missing.length) return true;
  return (
    missing.length === 1 &&
    movements.has(missing[0]) &&
    ![...words].some((w) => movements.has(w)) &&
    [...variant].filter((w) => words.has(w) && w !== "хват").length >= 2 &&
    [...variant].some(
      (w) => words.has(w) && !distinctions.has(w) && w !== "хват",
    )
  );
}
function score(words: Set<string>, variant: Set<string>) {
  if (!grounded(words, variant)) return 0;
  let hits = 0;
  for (const word of variant) if (words.has(word) && word !== "хват") hits++;
  return hits ? hits * 3 - variant.size : 0;
}
export function candidates(text: string) {
  const words = features(text);
  return index
    .map(({ id, name, variants }) => ({
      id,
      name,
      rank: Math.max(...variants.map((v) => score(words, v))),
    }))
    .filter((c) => c.rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map(({ id, name }) => ({ id, name }));
}
export function resolveChoice(
  id: number,
  quote: string,
  choices: ReturnType<typeof candidates>,
) {
  const choice = choices.find((c) => c.id === id);
  const item = index.find(e => e.id === id);
  if (!choice || !item || choice.name !== item.name) throw Error("name");
  const words = features(quote);
  if (!item.variants.some((v) => grounded(words, v))) throw Error("name");
  return item.name;
}

// Semantic fallback only when lexical retrieval failed. An explicit qualifier
// in the user's label must not disappear or turn into another variant.
export function semanticChoice(id: number, label: string, quote: string) {
  const item = index.find(e => e.id === id);
  const words = features(label);
  if (!item || !canon(quote).includes(canon(label)) ||
      !words.size || (words.size === 1 && [...words].some(w => movements.has(w))) ||
      !item.variants.some(v => [...words].every(w =>
        (!distinctions.has(w) && !movements.has(w)) || v.has(w))))
    throw Error("name");
  return item.name;
}
