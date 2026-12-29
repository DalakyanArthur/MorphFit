export const entryExamples = [
  ["Жим лёжа", "60 кг 3×8"],
  ["Присед", "80 кг 4×6"],
  ["Подтягивания", "8, 7, 6"],
] as const;

// Permanent ID | canonical name | aliases. Never renumber or recycle IDs.
export const catalog =
  `1|Жим лёжа|Жим штанги лёжа|Ржим лёжа|Режим лёжа|Рем лёжа|Жимлёжа|Жим лёжа со штангой
2|Жим лёжа узким хватом|Жим узким хватом
3|Жим лёжа широким хватом
4|Жим штанги на наклонной скамье|Наклонный жим штанги
5|Жим гантелей лёжа|Жим гантели лёжа
6|Жим гантелей на наклонной скамье|Жим гантелей в наклоне
7|Жим гантелей сидя
8|Жим гантелей стоя
9|Жим штанги стоя|Армейский жим
10|Жим штанги сидя
11|Жим Арнольда
12|Жим в тренажёре сидя
13|Жим в Смите лёжа
14|Отжимания|Отжимание|Отжимания от пола
15|Отжимания на брусьях|Отжимание на брусьях|Отжимания на брусях
16|Отжимания узким хватом
17|Отжимания широким хватом
18|Алмазные отжимания
19|Обратные отжимания от скамьи
20|Сведение рук в кроссовере
21|Сведение рук в тренажёре|Бабочка|Сведения рук в тренажёре|Сведения в тренажёре|Сведения рук сидя|Pec Deck|Peck Deck|Пек дек|Пэк дек|Пэк-дэк|Пек-дек|Пэк дэк|Пек дэк
22|Разведение гантелей лёжа|Разводка гантелей лёжа
23|Пуловер с гантелью
24|Пуловер в кроссовере
25|Подтягивания|Подтягивание|Подтягивания на турнике
26|Подтягивания узким хватом|Подтягивание узким хватом
27|Подтягивания широким хватом|Подтягивание широким хватом
28|Подтягивания обратным хватом
29|Подтягивания нейтральным хватом
30|Подтягивания в гравитроне
31|Австралийские подтягивания
32|Тяга верхнего блока к груди|Тяга верхнего блока в груди
33|Тяга верхнего блока|Вертикальная тяга
34|Тяга верхнего блока узким хватом
35|Тяга верхнего блока широким хватом
36|Тренажёр на широчайшие
37|Тяга горизонтального блока|Горизонтальная тяга|Горизонтальная тяга блока|Тяга нижнего блока к поясу
38|Тяга горизонтального блока узким хватом
39|Тяга штанги в наклоне|Тяга штанги к поясу в наклоне
40|Тяга гантели в наклоне
41|Тяга гантелей в наклоне
42|Тяга Т-грифа|Тяга т грифа
43|Тяга в хаммере
44|Тяга каната к лицу|Лицевая тяга
45|Тяга штанги к подбородку
46|Шраги с гантелями
47|Шраги со штангой
48|Гиперэкстензия|Гиперэкстензии
49|Обратная гиперэкстензия
50|Становая тяга|Классическая становая тяга
51|Становая тяга сумо|Тяга сумо
52|Румынская тяга|Румынка
53|Румынская тяга с гантелями
54|Румынская тяга со штангой
55|Мёртвая тяга
56|Приседания|Приседы|Присед
57|Приседания со штангой|Присед со штангой|Присяд со штангой
58|Фронтальные приседания|Фронтальный присед
59|Приседания с гантелями
60|Приседания в Смите|Присед в Смите
61|Гакк-приседания|Гакк приседания
62|Гоблет-присед|Кубковый присед
63|Болгарские выпады|Болгарские сплит-приседания
64|Выпады
65|Выпады с гантелями
66|Выпады назад
67|Выпады вперёд
68|Выпады в сторону
69|Жим ногами
70|Жим одной ногой
71|Разгибание ног в тренажёре|Разгибания ног в тренажёре|Разгибание ног|Разгибания ног
72|Сгибание ног лёжа
73|Сгибание ног сидя
74|Сведение ног в тренажёре
75|Разведение ног в тренажёре
76|Ягодичный мост|Ягодичный мостик
77|Ягодичный мост со штангой
78|Ягодичный мост в Смите
79|Отведение ноги назад в кроссовере
80|Зашагивания на платформу
81|Подъёмы на носки|Подъём на носки
82|Подъёмы на носки стоя|Подъём на носки стоя
83|Подъёмы на носки сидя|Подъём на носки сидя
84|Сгибание рук на бицепс|Сгибания рук на бицепс
85|Сгибание рук с гантелями|Подъём гантелей на бицепс
86|Сгибание рук со штангой|Подъём штанги на бицепс
87|Сгибание рук на скамье Скотта
88|Молотковые сгибания|Молотки|Молотковые сгибания рук
89|Концентрированные сгибания
90|Сгибание рук на нижнем блоке
91|Разгибание рук на блоке|Разгибание рук на блоке на трицепс|Разгибания рук на блоке на трицепс|Разгибания рук на блоке|Трицепс на блоке
92|Разгибание рук с канатом|Разгибание рук на трицепс с канатом|Разгибание рук на блоке с канатом
93|Разгибание рук из-за головы
94|Французский жим
95|Французский жим лёжа
96|Французский жим сидя
97|Разгибание руки с гантелью в наклоне
98|Подъём гантелей перед собой
99|Махи гантелями в стороны|Разведение гантелей в стороны
100|Махи гантелями в наклоне
101|Обратная бабочка
102|Скручивания
103|Обратные скручивания
104|Скручивания на блоке
105|Подъём ног в висе|Подъёмы ног в висе
106|Подъём коленей в висе
107|Подъём ног лёжа
108|Русский твист|Русские скручивания
109|Велосипед лёжа
110|Ролик для пресса
111|Бёрпи|Берпи
112|Махи гирей
113|Рывок гири
114|Толчок гири
115|Прыжки на тумбу`
    .split("\n")
    .map((line) => {
      const [id, name, ...aliases] = line.split("|");
      return { id: Number(id), name, aliases };
    });

export function fold(s: string) {
  return s.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}
const keys = new Map<string, string>();
for (const { name, aliases } of catalog)
  for (const variant of [name, ...aliases]) keys.set(fold(variant), name);
export const catalogPattern = [...keys.keys()]
  .sort((a, b) => b.length - a.length)
  .map((n) =>
    n
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/е/g, "[её]")
      .replaceAll(" ", "[ \\t]+"),
  )
  .join("|");
export function exactName(s: string) {
  return keys.get(fold(s));
}
const variants = [...keys].map(([label, name]) => ({
  name,
  words: label.split(" "),
}));
const shortWords = new Set<string>();
for (const { words } of variants)
  for (const word of words) {
    for (let n = 3; n < word.length; n++) shortWords.add(word.slice(0, n));
  }
// Require the same word count and order. Never infer a missing grip or implement.
function matchingLabels(label: string, allowMissingWords = false) {
  const matches = new Set<string>();
  const tokens = fold(label.replace(/\./g, " ")).split(" ");
  if (tokens.length < 2 || !tokens.some((t) => shortWords.has(t)))
    return matches;
  for (const { name, words } of variants) {
    if (
      (allowMissingWords
        ? words.length < tokens.length
        : words.length !== tokens.length) ||
      !tokens.every(
        (t, i) => words[i] === t || (t.length >= 3 && words[i].startsWith(t)),
      )
    )
      continue;
    matches.add(name);
    if (matches.size > 1) break;
  }
  return matches;
}
function shortName(label: string) {
  const matches = matchingLabels(label);
  return matches.size === 1 ? [...matches][0] : undefined;
}
// Incomplete shorthand such as «жим гант» still has several possible endings.
export function ambiguousLabel(label: string) {
  return !known(label) && matchingLabels(label, true).size > 1;
}
// A dot inside an abbreviated label must not become a fragment boundary.
export function expandLabels(text: string) {
  const joined = text.replace(
    /(?<![а-яё])([а-яё]+)\.[ \t]*(?=([а-яё]+|\d+))/gi,
    (raw, word: string, next: string) => {
      const token = fold(word),
        after = fold(next);
      if (!shortWords.has(token)) return raw;
      if (
        /^\d/.test(after) ||
        variants.some(({ words }) =>
          words.some(
            (w, i) =>
              w.length > token.length &&
              w.startsWith(token) &&
              words[i + 1]?.startsWith(after),
          ),
        )
      )
        return word + " ";
      return raw;
    },
  );
  return joined.replace(
    /(^|[;.!?,:\n]|[ \t]+(?:потом|затем|далее)[ \t]+)[ \t]*([а-яё]+(?:[ \t]+[а-яё]+){1,8})(?:[ \t]+[-–—][ \t]+([а-яё]+(?:[ \t]+[а-яё]+){1,8}))?(?=[ \t]*(?:\d|[;.!?,:\n—–-]|$))/gi,
    (raw, _prefix: string, label: string, alias?: string) => {
      const name = exactName(label) ?? shortName(label);
      if (!name) return raw;
      // Collapse a full label and its shorthand only before any set data.
      if (alias && (exactName(alias) ?? shortName(alias)) !== name) return raw;
      if (!alias && exactName(label)) return raw;
      return raw.slice(0, raw.indexOf(label)) + name;
    },
  );
}
export function known(s: string) {
  return keys.has(fold(s));
}
const ids = new Map(catalog.map(e => [e.name, e.id]));
export function exerciseKey(s: string) {
  const key = fold(s);
  if (!key) return "";
  const id = ids.get(keys.get(key) ?? shortName(key) ?? s);
  return id ? "mf:" + id : "custom:" + key;
}
// Only one substitution within a long word. Never remove equipment or grip.
function near(a: string, b: string) {
  if (a.length !== b.length || a.length < 8) return false;
  let changes = 0;
  const words = a.split(" "),
    other = b.split(" ");
  if (words.length !== other.length) return false;
  for (let i = 0; i < words.length; i++) {
    if (words[i] === other[i]) continue;
    if (words[i].length < 5 || words[i].length !== other[i].length)
      return false;
    for (let j = 0; j < words[i].length; j++)
      if (words[i][j] !== other[i][j] && ++changes > 1) return false;
  }
  return changes === 1;
}
export function normalizeName(s: string) {
  const name = s.trim().replace(/[\s,:–—-]+$/g, "");
  const key = fold(name);
  const exact = keys.get(key) ?? shortName(key);
  if (exact) return exact;
  const matches = new Set<string>();
  for (const [alias, n] of keys) if (near(key, alias)) matches.add(n);
  return matches.size === 1
    ? [...matches][0]
    : name.replace(/^./, (x) => x.toUpperCase());
}
