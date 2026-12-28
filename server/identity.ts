import type { DatabaseSync } from "node:sqlite";
import { catalog, exerciseKey, fold } from "../src/catalog";
import type { Workout } from "../src/domain";

const byId = new Map(catalog.map(e => ["mf:" + e.id, e.name]));
if (byId.size !== catalog.length) throw Error("Duplicate exercise ID");

export function identities(db: DatabaseSync) {
  db.exec("CREATE TABLE IF NOT EXISTS exercise_aliases(label TEXT PRIMARY KEY, target TEXT NOT NULL)");
  const aliases = new Map<string, string>();
  const refresh = () => {
    aliases.clear();
    for (const row of db.prepare("SELECT label,target FROM exercise_aliases ORDER BY length(label) DESC").all()) {
      const label = String(row.label), target = String(row.target);
      if (byId.has(target) && exerciseKey(label).startsWith("custom:"))
        aliases.set(label, target);
    }
  };
  refresh();
  function resolve(name: string, stored?: string) {
    const key = exerciseKey(name);
    const exerciseId = stored && byId.has(stored) ? stored :
      aliases.get(fold(name)) ?? key;
    return { name: byId.get(exerciseId) ?? name, exerciseId };
  }
  return {
    resolve,
    list: () => Array.from(aliases, ([label, target]) => ({label, target, name: byId.get(target)})),
    remember(label: string, target: string) {
      label = fold(label);
      if (!byId.has(target) || !exerciseKey(label).startsWith("custom:")) return false;
      db.prepare("INSERT OR IGNORE INTO exercise_aliases VALUES (?,?)").run(label, target);
      refresh();
      return aliases.get(label) === target;
    },
    forget(label: string) {
      db.prepare("DELETE FROM exercise_aliases WHERE label=?").run(fold(label));
      refresh();
    },
    // Keep old JSON untouched. Known IDs survive future display name changes.
    workout(w: Workout, stored = true): Workout {
      return {...w, exercises: w.exercises.map(e => ({
        ...e, ...resolve(e.name, stored ? e.exerciseId : undefined),
      }))};
    },
    expand(text: string) {
      if (!aliases.size) return text;
      const labels = [...aliases.keys()].map(s =>
        s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("е", "[её]").replaceAll(" ", "[ \\t]+"));
      // Only a whole exercise label at a fragment boundary, never a note substring.
      const rx = new RegExp("(^|[;.!?,\\n]|\\s(?:затем|потом|далее|и)\\s)([ \\t]*)(" +
        labels.join("|") + ")(?=[ \\t]*(?:$|[;.!?,:\\n]|[-–—]?\\s*\\d|(?:по|на|с весом)\\s+\\d))", "gi");
      return text.replace(rx, (_, prefix, gap, label) =>
        prefix + gap + byId.get(aliases.get(fold(label))!));
    },
  };
}
