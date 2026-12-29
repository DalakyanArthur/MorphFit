import { z } from "zod";

// Editing permits empty names, missing values and temporarily invalid input.
const state = z.object({
  time: z.number(),
  started: z.number(),
  key: z.uuid(),
  screen: z.enum(["text", "editor", "review", "home"]),
  adding: z.boolean().default(false),
  original: z.string().optional(),
  transcript: z.boolean().optional(),
  voiceSource: z.boolean().optional(),
  text: z.string().default(""),
  note: z.string().default(""),
  draft: z.object({
    title: z.string(),
    day: z.string(),
    duration: z.number().optional(),
    comment: z.string().optional(),
    source: z.string().optional(),
    exercises: z
      .array(
        z.object({
          name: z.string(),
          note: z.string(),
          noteEdited: z.boolean().optional(),
          exerciseId: z.string().max(100).optional(),
          suggestedAlias: z.string().max(80).optional(),
          sets: z
            .array(
              z.object({
                kg: z.number().nullable(),
                reps: z.number().nullable(),
                done: z.boolean().optional(),
                kgEdited: z.boolean().optional(),
                repsEdited: z.boolean().optional(),
              }),
            )
            .min(1)
            .max(20),
        }),
      )
      .min(1)
      .max(12),
  }),
});
type Snapshot = z.infer<typeof state>;
export const demoMode = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("demo")==="1";
const prefix = demoMode ? "morph-demo-active:" : "morph-active:";
const legacy = demoMode ? "morph-demo-draft" : "morph-draft";
export function decodeDraft(raw: string | null) {
  if (!raw) return;
  try {
    return state.safeParse(JSON.parse(raw)).data;
  } catch {
    return;
  }
}
export function restore() {
  try {
    const old = decodeDraft(sessionStorage.getItem(legacy));
    if (old && Date.now() - old.time < 86400000) return old;
  } catch {}
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => decodeDraft(localStorage.getItem(k)))
      .filter((r): r is Snapshot => !!r)
      .sort((a, b) => b.time - a.time)[0];
  } catch {
    return;
  }
}
export function persist(snapshot: Snapshot) {
  const raw = JSON.stringify(snapshot);
  try {
    localStorage.setItem(prefix + snapshot.key, raw);
    try {
      sessionStorage.removeItem(legacy);
    } catch {}
    return true;
  } catch {
    try {
      sessionStorage.setItem(legacy, raw);
    } catch {}
    return false;
  }
}
export function forget(key: string) {
  try {
    sessionStorage.removeItem(legacy);
  } catch {}
  try {
    localStorage.removeItem(prefix + key);
    return true;
  } catch {
    return false;
  }
}
