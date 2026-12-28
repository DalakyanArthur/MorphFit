import type { Saved } from "./domain";

export function monthAt(month: string, delta: number) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export function calendarMonth(month: string, items: Pick<Saved, "day">[]) {
  const first = new Date(month + "-01T00:00:00Z");
  const offset = (first.getUTCDay() + 6) % 7;
  const title = first.toLocaleDateString("ru-RU", {
    month: "long",
    timeZone: "UTC",
  });
  first.setUTCMonth(first.getUTCMonth() + 1, 0);
  const counts = new Map<string, number>();
  let total = 0;
  for (const { day } of items) {
    if (day.slice(0, 7) !== month) continue;
    counts.set(day, (counts.get(day) ?? 0) + 1);
    total++;
  }
  const rule = new Intl.PluralRules("ru").select(total);
  const label =
    rule === "one"
      ? "тренировка"
      : rule === "few"
        ? "тренировки"
        : "тренировок";
  return {
    title: title[0].toUpperCase() + title.slice(1) + " " + month.slice(0, 4),
    caption: total + " " + label,
    offset,
    days: Array.from({ length: first.getUTCDate() }, (_, i) => {
      const day = month + "-" + String(i + 1).padStart(2, "0");
      return { day, count: counts.get(day) ?? 0 };
    }),
  };
}
