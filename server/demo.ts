import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { catalog } from "../src/catalog";
import { finishedWorkoutFor, today } from "../src/domain";
import { shift } from "../src/progress";

type Movement = [id: number, kg: number | null, step: number, reps: number];
const plans: [string, Movement[]][] = [
  [
    "Грудь и плечи",
    [
      [1, 55, 2.5, 8],
      [5, 18, 2, 10],
      [21, 30, 5, 12],
      [7, 14, 2, 8],
      [99, 6, 1, 12],
    ],
  ],
  [
    "Ноги",
    [
      [56, 65, 5, 8],
      [52, 55, 2.5, 10],
      [69, 105, 5, 10],
      [71, 35, 5, 12],
    ],
  ],
  [
    "Спина и бицепс",
    [
      [25, null, 0, 6],
      [33, 40, 2.5, 10],
      [37, 35, 5, 10],
      [85, 10, 1, 10],
      [88, 10, 1, 12],
    ],
  ],
];

export function seedDemo(db: DatabaseSync, end = today()) {
  const finishedWorkout = finishedWorkoutFor(() => end);
  db.exec(
    "CREATE TABLE IF NOT EXISTS demo_seed (id INTEGER PRIMARY KEY, anchor TEXT)",
  );
  if (db.prepare("SELECT id FROM demo_seed WHERE id=1").get()) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (
      db.prepare("INSERT OR IGNORE INTO demo_seed VALUES (1,?)").run(end)
        .changes
    ) {
      const insert = db.prepare(
        "INSERT INTO workouts(id,day,payload) VALUES(?,?,?)",
      );
      for (let week = 0; week < 13; week++) {
        const light = week === 6;
        for (let slot = 0; slot < 3; slot++) {
          const offset =
            week * 7 + [0, 2, 5][slot] + (slot === 1 && week % 3 === 1 ? 1 : 0);
          if (
            offset >= 90 ||
            (week === 3 && slot === 1) ||
            (light && slot === 2)
          )
            continue;
          const [title, plan] = plans[slot];
          const exercises = plan.map(([id, base, step, reps], i) => {
            const name = catalog.find((e) => e.id === id)!.name;
            const level = Math.floor(week / (3 + (i % 2)));
            const weight = base === null ? null : base + step * level;
            const kg =
              weight === null
                ? null
                : light
                  ? Math.round((weight * 0.8) / 2.5) * 2.5
                  : weight;
            const count = light ? 2 : i === 0 ? 4 : 3;
            return {
              name,
              exerciseId: "mf:" + id,
              note:
                i === 0 && light ? "Лёгкая неделя, работаю над техникой." : "",
              sets: Array.from({ length: count }, (_, j) => ({
                kg,
                reps:
                  reps +
                  (kg === null ? level : 0) +
                  ((week + i) % 3) -
                  Math.floor(j / 2) -
                  (j === count - 1 ? 1 : 0),
                done: !(week === 8 && i === 2 && j === count - 1),
              })),
            };
          });
          const day = shift(end, offset - 89);
          const workout = finishedWorkout.parse({
            day,
            title,
            duration: ((light ? 32 : 47) + ((week * 5 + slot * 7) % 14)) * 60,
            exercises,
          });
          insert.run(randomUUID(), day, JSON.stringify(workout));
        }
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
