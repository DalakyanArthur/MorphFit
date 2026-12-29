import { useListFade } from "./useListFade";
import {demoMode} from "./drafts";
import { GrowingField } from "./GrowingField";
import { Skeleton, useDelayedLoading } from "./skeleton";
import { Progress } from "./ProgressView";
import { HistoryCalendar, type HistoryFilter } from "./HistoryCalendar";
type Job = "mic" | "voice" | "parse" | "save" | "delete" | "check";
import { catalog, entryExamples, exactName, exerciseKey, fold } from "./catalog";
type Alias = { label: string; target: string; name: string };
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  Trophy,
  Ellipsis,
  AudioLines,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  Dumbbell,
  History,
  House,
  Layers,
  MessageSquareText,
  Mic,
  Plus,
  Settings2,
  Square,
  Trash2,
  Weight,
  X,
  CalendarDays,
  Pencil,
  Keyboard,
  ShieldCheck,
} from "lucide-react";
import {
  revisedExercises,
  validReps,
  blank,
  planned,
  earlierWorkouts,
  benchmark,
  performanceLines,
  exerciseTotals,
  audioSeconds,
  canon,
  previous,
  stats,
  today,
  total,
  finishedWorkout,
  forHistory,
  workoutProblem,
  repsProblem,
  type Problem,
  revisionConflict,
  type Workout,
  type Exercise,
  type Saved,
  type Draft,
} from "./domain";
import { restore, persist, forget } from "./drafts";
import { record } from "./microphone";
import "./app.css";
import { enableMouseGestures } from "./mouseGestures";
const example =
  "Подтягивания 8, 7 и 6, последний подход тяжело. Тяга горизонтального блока 35 кг 3 по 8";
const fmt = (day: string) =>
  new Date(day + "T12:00:00").toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
  });
const reps = (e: Exercise) => e.sets.map((s) => s.reps).join(" · ");
const fresh = (): Workout => ({
  title: "Силовая тренировка",
  day: today(),
  exercises: [blank()],
});
type Screen =
  | "home"
  | "text"
  | "recording"
  | "editor"
  | "review"
  | "history"
  | "progress"
  | "result"
  | "settings";
const labels = {
  home: "Главная",
  text: "Ввод текстом",
  recording: "Голосовой ввод",
  editor: "Тренировка",
  review: "Итог тренировки",
  history: "История",
  progress: "Прогресс",
  result: "Итог тренировки",
  settings: "Настройки",
};
const jobTitle: Record<Job, string> = {
  mic: "Микрофон недоступен",
  voice: "Распознавание речи",
  parse: "Разбор записи",
  save: "Сохранение тренировки",
  delete: "Удаление тренировки",
  check: "Подключение к GigaChat",
};
function ProblemText({ title, message }: Problem) {
  return (
    <span className="problemText">
      <strong>{title}</strong>
      <span>{message}</span>
    </span>
  );
}
class ApiError extends Error {
  constructor(
    message: string,
    readonly title?: string,
  ) {
    super(message);
  }
}
async function api<T>(
  url: string,
  body?: unknown,
  id?: string,
  method?: string,
): Promise<T> {
  const binary = body instanceof ArrayBuffer;
  const headers: Record<string, string> = {
    "x-morph": "1",
    "x-morph-offset": String(new Date().getTimezoneOffset()),
  };
  if (body !== undefined)
    headers["Content-Type"] = binary
      ? "application/octet-stream"
      : "application/json";
  if (id) headers["Idempotency-Key"] = id;
  let response: Response;
  try {
    response = await fetch((demoMode ? "/demo/api/" : "/api/") + url, {
      headers,
      method: method || (body === undefined ? "GET" : "POST"),
      body: binary ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(
        binary ? 190000 : url === "parse" || url === "analysis" ? 75000 : 32000,
      ),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError")
      throw Error("Сервер не ответил вовремя. Повтори попытку.");
    throw Error(
      "Связь с локальным сервером потеряна. Проверь запуск и повтори.",
    );
  }
  const data = await response.json();
  if (!response.ok)
    throw new ApiError(
      data.error || "Не удалось выполнить действие.",
      data.title,
    );
  return data;
}
function Wave({ meter }: { meter?: AnalyserNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!meter) return;
    const samples = new Uint8Array(meter.frequencyBinCount);
    let frame: number;
    function paint() {
      meter!.getByteTimeDomainData(samples);
      Array.from(ref.current?.children || []).forEach(
        (el, i) =>
          ((el as HTMLElement).style.height =
            4 + Math.min(64, Math.abs(samples[i * 2] - 128) * 1.8) + "px"),
      );
      frame = requestAnimationFrame(paint);
    }
    paint();
    return () => cancelAnimationFrame(frame);
  }, [meter]);
  return (
    <div ref={ref} className="wave" aria-hidden>
      {Array.from({ length: 59 }, (_, i) => (
        <i
          key={i}
          style={{
            height:
              5 +
              (0.5 + 0.5 * Math.sin(i * 0.48)) *
                (10 + 25 * Math.sin(i * 0.055) ** 2) *
                (0.5 + 0.5 * Math.cos(i * 2.7)),
          }}
        />
      ))}
    </div>
  );
}
const plural = new Intl.PluralRules("ru");
function noun(n: number, one: string, few: string, many: string) {
  const form = plural.select(n);
  return form === "one" ? one : form === "few" ? few : many;
}
function Metrics({ w }: { w: Workout }) {
  const m = stats(w);
  return (
    <div className="metrics">
      {[
        [m.count, noun(m.count, "подход", "подхода", "подходов"), Dumbbell],
        [
          w.exercises.length,
          noun(w.exercises.length, "упражнение", "упражнения", "упражнений"),
          Layers,
        ],
        [
          m.volume ? Math.round(m.volume) : m.reps,
          m.volume
            ? "объём, кг"
            : noun(m.reps, "повторение", "повторения", "повторений"),
          Weight,
        ],
      ].map(([n, l, Icon]: any) => (
        <div key={l}>
          <b style={{ "--chars": Number(n).toLocaleString("ru-RU").length } as React.CSSProperties}>
            {Number(n).toLocaleString("ru-RU")}
          </b>
          <small>{l}</small>
          <Icon size={20} />
        </div>
      ))}
    </div>
  );
}
const clock = (s: number) =>
  [
    ...(s >= 3600 ? [Math.floor(s / 3600)] : []),
    Math.floor(s / 60) % 60,
    s % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
function Live({ w, started }: { w: Workout; started: number }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const m = stats(w);
  return (
    <div className="live">
      {[
        [clock(Math.max(0, Math.floor((now - started) / 1000))), "Время"],
        [m.volume, "Объём, кг"],
        [m.count, "Подходы"],
      ].map(([n, label]) => (
        <div key={label}>
          {n}
          <small>{label}</small>
        </div>
      ))}
    </div>
  );
}
function SwipeSet({ children, number, checked, remove }: {
  children: React.ReactNode; number: number; checked: boolean; remove: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; moving: boolean } | null>(null);
  const swiped = useRef(false);
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  function finish() {
    drag.current = null;
    box.current?.style.removeProperty("--shift");
    box.current?.classList.remove("dragging");
  }
  return (
    <div ref={box} className={"swipeSet" + (open ? " revealed" : "")}
      onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
      <div className={"sets" + (checked ? " checked" : "")}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          swiped.current = false;
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moving: false };
        }}
        onPointerMove={e => {
          const start = drag.current;
          if (!start || start.id !== e.pointerId) return;
          const dx = e.clientX - start.x, dy = e.clientY - start.y;
          if (!start.moving) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
            if (Math.abs(dy) >= Math.abs(dx)) return finish();
            e.currentTarget.setPointerCapture(e.pointerId);
            start.moving = swiped.current = true;
            box.current?.classList.add("dragging");
          }
          const scale = e.currentTarget.getBoundingClientRect().width / e.currentTarget.offsetWidth;
          const shift = Math.max(-48, Math.min(0, (open ? -48 : 0) + dx / scale));
          box.current?.style.setProperty("--shift", shift + "px");
        }}
        onPointerUp={e => {
          const start = drag.current;
          if (start?.id !== e.pointerId) return;
          if (start.moving) setOpen(e.clientX - start.x < (open ? 18 : -18));
          finish();
        }}
        onPointerCancel={finish}
        onClickCapture={e => {
          if (swiped.current && e.detail) { e.preventDefault(); e.stopPropagation(); }
          else setOpen(false);
        }}
      >{children}</div>
      <button className="deleteSet" aria-label={"Удалить подход " + number}
        onFocus={() => setOpen(true)}
        onClick={() => { setOpen(false); remove(); }}>
        <Trash2 size={19} aria-hidden="true" />
      </button>
    </div>
  );
}

function ExerciseTotals({ ex }: { ex: Exercise }) {
  if (!ex.sets.length || ex.sets.some((s) => !s.done || !validReps(s.reps)))
    return null;
  const { volume, oneRepMax } = exerciseTotals(ex);
  return (
    <div className="row subtotal" aria-live="polite">
      {oneRepMax !== null && (
        <div aria-label="Расчётный максимум на одно повторение">
          <small>1ПМ</small>
          <b>≈ {oneRepMax.toLocaleString("ru-RU")} кг</b>
        </div>
      )}
      <div>
        <small>{volume > 0 ? "Объём" : "Всего повторений"}</small>
        <b>{volume > 0 ? volume.toLocaleString("ru-RU") + " кг" : total(ex)}</b>
      </div>
    </div>
  );
}
type Context = { w: Workout; items: Saved[] };
function Benchmarks({ e, w, items }: Context & { e: Exercise }) {
  const { last, best, record } = benchmark(e, w, items);
  if (!best)
    return (
      <div className="bench">
        <small>Нет прошлых результатов</small>
      </div>
    );
  return (
    <div className="bench">
      <div>
        <small>Прошлый раз</small>
        {performanceLines(last).map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </div>
      <div className={record ? "personalBest improved" : "personalBest"}>
        <small>
          <Trophy size={14} aria-hidden="true" />
          {record ? "Новый рекорд" : "Рекорд"}
        </small>
        <div>{performanceLines([best])[0]}</div>
      </div>
    </div>
  );
}
function WorkoutActions({
  edit,
  remove,
  exercise = false,
  noteAction,
}: {
  noteAction?: { hasNote: boolean; run: () => void };
  edit: () => void;
  remove: () => void;
  exercise?: boolean;
}) {
  const [expanded, toggle] = useState(false);
  const [confirming, confirmRemove] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expanded) return;
    ref.current
      ?.querySelector(".workoutMenu")
      ?.scrollIntoView({ block: "nearest" });
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        toggle(false);
        ref.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [expanded]);
  return (
    <div
      ref={ref}
      className="workoutActions"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          toggle(false);
      }}
    >
      <button
        className={exercise ? "exerciseMore" : "round"}
        aria-label={
          exercise ? "Действия с упражнением" : "Действия с тренировкой"
        }
        aria-expanded={expanded}
        onClick={() => {
          confirmRemove(false);
          toggle(!expanded);
        }}
      >
        <Ellipsis />
      </button>
      {expanded && (
        <div className="workoutMenu">
          <button
            onClick={() => {
              toggle(false);
              if (!confirming) edit();
            }}
          >
            {confirming ? <X size={19} /> : <Pencil size={19} />}
            {confirming
              ? "Отмена"
              : exercise
                ? "Изменить упражнение"
                : "Редактировать"}
          </button>
          {noteAction && !confirming && (
            <button
              onClick={() => {
                toggle(false);
                noteAction.run();
              }}
            >
              {noteAction.hasNote ? <Trash2 size={19} /> : <MessageSquareText size={19} />}
              {noteAction.hasNote ? "Удалить заметку" : "Добавить заметку"}
            </button>
          )}
          <button
            className="danger"
            onClick={() => {
              if (exercise && !confirming) {
                confirmRemove(true);
                return;
              }
              toggle(false);
              remove();
            }}
          >
            <Trash2 size={20} />
            {exercise
              ? confirming
                ? "Подтвердить удаление"
                : "Удалить упражнение"
              : "Удалить тренировку"}
          </button>
        </div>
      )}
    </div>
  );
}
function ExerciseChoice({
  aliases,
  name,
  close,
  save,
}: {
  name: string;
  close: () => void;
  aliases: Alias[];
  save: (value: string) => void;
}) {
  const [value, setValue] = useState(name);
  const [typed, setTyped] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    field.current?.select();
    return () => modal?.close();
  }, []);
  function apply() {
    if (value.trim()) save(exactName(value) ??
      aliases.find(a => a.label === fold(value))?.name ?? value.trim());
  }
  const query = typed ? fold(value) : "";
  const results = useListFade(query);
  const options = catalog.filter((e) =>
    [e.name, ...e.aliases].some((s) => fold(s).includes(query)) ||
      aliases.some(a => a.name === e.name && a.label.includes(query)),
  );
  return (
    <dialog
      ref={dialog}
      className="choiceDialog"
      aria-label={name ? "Изменить упражнение" : "Добавить упражнение"}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
      }}
    >
    <form
      className="exerciseChoice"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <h3>{name ? "Изменить упражнение" : "Добавить упражнение"}</h3>
      <GrowingField
        ref={field}
        autoFocus
        aria-label="Новое название упражнения"
        placeholder="Напиши название или выбери из списка"
        maxLength={80}
        value={value}
        onChange={(e) => {
          setTyped(true);
          setValue(e.target.value);
        }}
      />
      <div ref={results} className="choiceList exerciseResults">
        {options.map((e) => (
          <button
            type="button"
            key={e.name}
            aria-pressed={e.name === value}
            onClick={() => save(e.name)}
          >
            {e.name}
            {e.name === value && <Check size={16} />}
          </button>
        ))}
        {!options.length && (
          <button type="button" onClick={apply} disabled={!value.trim()}>
            Использовать «{value.trim()}»
          </button>
        )}
      </div>
    </form>
    </dialog>
  );
}
function DurationFields({ time, onChange }: { time: string[]; onChange: (time: string[]) => void }) {
  return (
    <fieldset>
      <legend>Длительность</legend>
      <div className="row">
        {["Часы", "Минуты", "Секунды"].map((unit, i) => (
          <label key={unit}>
            <input
              inputMode="numeric"
              maxLength={2}
              placeholder="00"
              value={time[i]}
              onFocus={(ev) => ev.target.select()}
              onChange={(ev) => {
                const value = ev.target.value;
                if (/^\d{0,2}$/.test(value))
                  onChange(time.map((v, k) => k === i ? value : v));
              }}
            />
            <small>{unit}</small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
function durationSeconds(time: string[]) {
  const [hours, minutes, seconds] = time.map(Number);
  const duration = hours * 3600 + minutes * 60 + seconds;
  return minutes > 59 || seconds > 59 || duration > 86400 ? null : duration;
}
function editFields(w: Workout) {
  return {
    title: w.title,
    comment: w.comment ?? "",
    time:
      w.duration === undefined
        ? ["", "", ""]
        : clock(w.duration).padStart(8, "00:").split(":"),
  };
}
function Summary({
  w,
  items,
  update,
}: Context & { update?: (w: Workout) => void }) {
  const m = stats(w),
    old = earlierWorkouts(w, items);
  const records = w.exercises.flatMap((e) => {
    const b = benchmark(e, w, items);
    return b.record && b.best ? [[e.name, performanceLines([b.best])[0]]] : [];
  });
  if (old.length && m.volume > Math.max(...old.map((a) => stats(a).volume)))
    records.push(["Самый большой объём", m.volume + " кг"]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [time, setTime] = useState(() => editFields(w).time);
  const [invalid, setInvalid] = useState(false);
  const d = w.duration ?? 0;
  return (
    <>
      {update && (
        <dialog ref={dialog} className="durationDialog" aria-label="Изменить длительность">
          <form className="editWorkout" onSubmit={(event) => {
            event.preventDefault();
            const duration = durationSeconds(time);
            if (duration === null || !time.some(Boolean)) return setInvalid(true);
            update({ ...w, duration });
            dialog.current?.close();
          }}>
            <DurationFields time={time} onChange={(value) => { setTime(value); setInvalid(false); }} />
            {invalid && <p role="alert">Проверь часы, минуты и секунды.</p>}
            <div className="row">
              <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Отмена</button>
              <button type="submit" className="primary">Готово</button>
            </div>
          </form>
        </dialog>
      )}
      <section className="card overview">
        <div className="row">
          <small>Силовая тренировка</small>
          {!update && <small>{fmt(w.day)}</small>}
        </div>
        <h2>{w.title}</h2>
        <div className="tiles">
          <div>
            <small>Длительность</small>
            <button
              disabled={!update}
              onClick={() => {
                setTime(editFields(w).time);
                setInvalid(false);
                dialog.current?.showModal();
              }}
              aria-label="Изменить длительность"
            >
              {w.duration === undefined ? "—" : clock(d)}
              {update && <Pencil size={16} />}
            </button>
          </div>
          <div>
            <small>Объём</small>
            {m.volume} кг
          </div>
          <div>
            <small>Подходы</small>
            {m.count} из {w.exercises.reduce((n, e) => n + e.sets.length, 0)}
          </div>
        </div>
      </section>
      {records.length > 0 && (
        <>
          <h3>Рекорды</h3>
          <div className="awards">
            {records.map(([label, value], i) => (
              <div key={i}>
                <Trophy size={32} />
                <small>{label}</small>
                <b>{value}</b>
              </div>
            ))}
          </div>
        </>
      )}
      <h3>Упражнения</h3>
      <section className="card results">
        {w.exercises.map((e, i) => {
          const p = previous(w, e, items);
          return (
            <details key={i}>
              <summary>
                <span>{e.name}</span>
                <span>
                  {e.sets.map((s, k) => (
                    <span className={s.done === false ? "missed" : ""} key={k}>
                      {s.kg !== null ? s.kg + " кг × " : ""}
                      {s.reps ?? "—"}
                      {s.kg === null ? " повт." : ""}
                    </span>
                  ))}
                </span>
              </summary>
              {e.note && <p className="savedComment">{e.note}</p>}
              <small>
                Повторений · {total(e)}
                {p
                  ? " · " +
                    (update ? "Прошлый раз" : fmt(p.day)) +
                    " · " +
                    reps(p.ex) +
                    " (" +
                    (p.diff > 0 ? "+" : "") +
                    p.diff +
                    ")"
                  : ""}
              </small>
            </details>
          );
        })}
      </section>
      {w.exercises.some((e) => e.sets.some((s) => s.done === false)) && (
        <small>Зачёркнутые подходы не вошли в итог.</small>
      )}
      {(update || w.comment) && (
        <>
          <h3>Заметка</h3>
          {update ? (
            <GrowingField multiline
              className="comment"
              aria-label="Заметка к тренировке"
              placeholder="Как прошла тренировка?"
              maxLength={500}
              value={w.comment ?? ""}
              onChange={(ev) => update({ ...w, comment: ev.target.value })}
            />
          ) : (
            <p className="savedComment">{w.comment}</p>
          )}
        </>
      )}
      <div className="push" />
    </>
  );
}
function Source({
  voice,
  value,
  current,
  onSave,
}: {
  voice: boolean;
  value?: string;
  current: Exercise[];
  onSave: (value: string, parsed: Draft) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const delayed = useDelayedLoading(pending ? "dialog" : "");
  const [failure, setFailure] = useState("");
  const [conflict, setConflict] = useState<Draft>();
  const field = useRef<HTMLTextAreaElement>(null);
  const highlight = useRef("");
  useEffect(() => {
    if (!pending && failure && field.current) {
      const needle = highlight.current;
      const start = needle
        ? input.toLowerCase().indexOf(needle.toLowerCase())
        : -1;
      if (start >= 0) {
        field.current.focus();
        field.current.setSelectionRange(start, start + needle.length);
      }
    }
  }, [pending, failure, input]);
  if (!value) return null;
  async function commit() {
    if (conflict) {
      onSave(input.trim(), conflict);
      dialog.current?.close();
      return;
    }
    highlight.current = "";
    setPending(true);
    setFailure("");
    try {
      if (input.trim().length > 6000)
        throw Error("Сократи текст или разбери запись по частям.");
      const response = await api<Draft>("parse", { text: input.trim(), voice });
      highlight.current = response.issues?.[0]?.fragment || "";
      if (response.issues?.length || response.message)
        throw Error(response.message + " Тренировка не изменена.");
      if (!response.exercises.some((e) => e.name))
        throw Error(response.message || "Не удалось разобрать запись.");
      const warning = revisionConflict(current, response.exercises);
      if (warning) {
        setConflict(response);
        setFailure(warning);
        return;
      }
      onSave(input.trim(), response);
      dialog.current?.close();
    } catch (err) {
      setFailure((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="source">
      <div className="row">
        <details>
          <summary className="disclosure">
            Исходная запись
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <p>{value}</p>
        </details>
        <button
          aria-label="Редактировать исходную запись"
          onClick={() => {
            setInput(value);
            setConflict(undefined);
            setFailure("");
            dialog.current?.showModal();
          }}
        >
          <Pencil size={17} />
        </button>
      </div>
      <dialog
        ref={dialog}
        aria-label="Исходная запись"
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        <h3>Исходная запись</h3>
        {delayed ? (
          <Skeleton view="dialog" />
        ) : (
          <>
            <textarea
              ref={field}
              autoFocus
              aria-label="Текст исходной записи"
              value={input}
              disabled={pending}
              maxLength={72100}
              onChange={(e) => {
                setInput(e.target.value);
                setConflict(undefined);
                setFailure("");
              }}
            />
            <small>
              Измени текст, чтобы обновить упражнения и подходы в тренировке.
            </small>
            {failure && (
              <p role="alert">
                <ProblemText
                  title={
                    conflict ? "Проверь изменения" : "Разбор исходной записи"
                  }
                  message={failure}
                />
              </p>
            )}
            <div className="row">
              <button
                className="secondary"
                disabled={pending}
                onClick={() => dialog.current?.close()}
              >
                Отмена
              </button>
              <button
                className="primary"
                disabled={pending || !input.trim()}
                onClick={commit}
              >
                {conflict ? "Заменить" : "Разобрать заново"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
function App() {
  const [initial] = useState(restore);
  const [screen, setScreen] = useState<Screen>(initial?.screen || "home");
  const [minimized, setMinimized] = useState(initial?.screen === "home");
  const [from, setFrom] = useState<Screen>("home");
  const [text, setText] = useState<string>(initial?.text || "");
  const [draft, setDraft] = useState<Workout>(() => {
    if (!initial?.draft) return fresh();
    const { source, ...fields } = initial.draft;
    return {
      ...fields,
      day: fields.day && fields.day <= today() ? fields.day : today(),
    };
  });
  const [original, setOriginal] = useState<string>(
    initial?.original ??
      initial?.draft?.source ??
      (initial?.screen === "editor" ? initial.text : "") ??
      "",
  );
  const [key, setKey] = useState<string>(initial?.key || crypto.randomUUID());

  const [note, setNote] = useState<string>(initial?.note || "");
  const [changes, setChanges] = useState<ReturnType<typeof editFields>>();
  const [saved, setSaved] = useState<Saved>();
  const [items, setItems] = useState<Saved[]>([]);
  const [aliases, setAliases] = useState<Alias[]>([]);
  const [aliasForm, setAliasForm] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>(() => ({
    month: today().slice(0, 7),
  }));
  const historyScroll = useRef(0);
  React.useLayoutEffect(() => {
    if (screen === "history")
      document
        .querySelector("main.history")
        ?.scrollTo(0, historyScroll.current);
  }, [screen]);
  const [error, setError] = useState<Problem | null>(null),
    [busy, setBusy] = useState<Job | "">(""),
    [check, setCheck] = useState("");
  const [status, setStatus] = useState({
    configured: false,
    voice: false,
  });

  const [loaded, setLoaded] = useState(false);
  const [mic, setMic] = useState<Awaited<ReturnType<typeof record>>>();
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState(initial?.transcript ?? false);
  const [voiceSource, setVoiceSource] = useState(initial?.voiceSource ?? false);
  const [recordingFrom, setRecordingFrom] = useState<Screen>("home");
  const [confirm, setConfirm] = useState(false);
  const [adding, setAdding] = useState<boolean>(initial?.adding || false);
  const [started, setStarted] = useState<number>(
    initial?.started || Date.now(),
  );
  const elapsed = () =>
    Math.min(86400, Math.max(0, Math.floor((Date.now() - started) / 1000)));
  const [menu, setMenu] = useState<number | "add">(-1);
  const [commentIndex, setCommentIndex] = useState<number | null>(null);
  const last = items[0];
  const nav = ["home", "history", "progress", "settings"].includes(screen);
  const go = (s: Screen) => {
    if (s === "editor") setMinimized(false);
    setMenu(-1);
    setChanges(undefined);
    setScreen(s);
    setError(null);
    setConfirm(false);
    document.querySelector("main")?.scrollTo(0, 0);
  };
  const [refreshing, refresh] = useState(true);
  const [loadFailed, failed] = useState(false);
  const requestId = useRef(0);
  const load = () => {
    const id = ++requestId.current;
    refresh(true);
    failed(false);
    return Promise.all([api<Saved[]>("workouts"), api<typeof status>("status"), api<Alias[]>("aliases")])
      .then(([a, b, names]) => {
        if (id !== requestId.current) return;
        setItems(a);
        setAliases(names);
        setStatus(b);
        setLoaded(true);
      })
      .catch((e) => {
        if (id === requestId.current) {
          failed(true);
          throw e;
        }
      })
      .finally(() => {
        if (id === requestId.current) refresh(false);
      });
  };
  useEffect(() => {
    load().catch((e) =>
      setError({ title: "Загрузка дневника", message: e.message }),
    );
  }, []);
  const activeKey = useRef<string | null>(null);
  useEffect(() => {
    const snapshotScreen = screen === "recording" ? "text" :
      screen === "review" || screen === "text" || screen === "editor" ? screen :
      minimized ? "home" : null;
    if (snapshotScreen) {
      activeKey.current = key;
      if (
        !persist({
          time: Date.now(),
          adding,
          original,
          transcript,
          voiceSource,
          started,
          screen: snapshotScreen,
          text,
          draft,
          key,
          note,
        })
      )
        setError({
          title: "Черновик не сохранён",
          message: "Не закрывай вкладку. Проверь доступ к хранилищу браузера.",
        });
    } else if (activeKey.current) {
      if (!forget(activeKey.current))
        setError({
          title: "Черновик",
          message: "Не удалось удалить локальную копию.",
        });
      activeKey.current = null;
    }
  }, [screen, minimized, text, draft, key, note, adding, started, original, transcript, voiceSource]);
  useEffect(() => {
    if (!mic) return;
    const start = Date.now();
    const t = setInterval(() => {
      const n = Math.floor((Date.now() - start) / 1000);
      setSeconds(n);
      if (n >= audioSeconds) {
        clearInterval(t);
        finish();
      }
    }, 250);
    return () => {
      clearInterval(t);
      mic.stop();
    };
  }, [mic]);
  async function task(label: Job, fn: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError({
        title: e instanceof ApiError && e.title ? e.title : jobTitle[label],
        message: (e as Error).message,
      });
    } finally {
      setBusy("");
    }
  }
  function open(item: Saved, origin: Screen) {
    if (origin === "history")
      historyScroll.current =
        document.querySelector("main.history")?.scrollTop ?? 0;
    setSaved(item);
    setFrom(origin);
    go("result");
  }
  function start(value = "", voice = false) {
    if (minimized) {
      if (screen === "home" && draft.exercises.length < 12) extend(voice);
      else go("editor");
      return;
    }
    setAdding(false);
    setMenu(-1);
    setOriginal("");
    setVoiceSource(false);
    setText(value);
    setKey(crypto.randomUUID());
    setDraft(fresh());

    setNote("");
    setTranscript(false);
    if (voice) listen();
    else go("text");
  }
  function listen() {
    task("mic", async () => {
      try {
        const m = await record();
        setRecordingFrom(screen);
        setMic(m);
        setSeconds(0);
        go("recording");
      } catch {
        go("text");
        throw Error(
          "Не удалось включить микрофон. Разреши доступ в браузере или введи текст.",
        );
      }
    });
  }
  function finish() {
    if (!mic) return;
    const audio = mic.stop();
    setMic(undefined);
    task("voice", async () => {
      try {
        const r = await api<{ text: string }>("voice", audio);
        setText((t) => [t, r.text].filter(Boolean).join(" "));
        setTranscript(true);
      } finally {
        go("text");
      }
    });
  }
  function extend(voice: boolean) {
    setAdding(true);
    setText("");
    setTranscript(false);
    setMenu(-1);
    if (voice) listen();
    else go("text");
  }
  function append(exercises: Exercise[], extraText = "") {
    const base = draft.exercises.filter(
      (e) =>
        e.name.trim() ||
        e.note.trim() ||
        e.sets.some((s) => s.reps || s.kg !== null || s.done === true),
    );
    if (base.length + exercises.length > 12)
      throw Error("Слишком много упражнений. Раздели тренировку на части.");
    const source = [original, extraText.trim()].filter(Boolean).join("\n");
    if (source.length > 72100)
      throw Error("Сократи исходную запись перед добавлением упражнения.");
    setOriginal(source);
    if (extraText && transcript) setVoiceSource(true);
    setDraft({
      ...draft,
      exercises: [...base, ...planned(exercises)],
    });
    setAdding(false);
    setText("");
    go("editor");
    requestAnimationFrame(() =>
      document
        .querySelectorAll(".exercise")
        [base.length]?.scrollIntoView({ block: "start" }),
    );
  }
  function manual(extra = false) {
    if (extra) {
      append([blank()]);
      setNote("");
      return;
    }
    setStarted(Date.now());

    setNote("");
    setDraft(fresh());
    if (screen !== "text") setKey(crypto.randomUUID());
    go("editor");
  }
  function parse() {
    task("parse", async () => {
      if (text.trim().length > 6000)
        throw Error("Сократи текст или разбери запись по частям.");
      const d = await api<Draft>("parse", { text, voice: transcript });
      if (!d.exercises.some((e) => e.name))
        throw Error(
          d.message || "Не удалось разобрать упражнение. Уточни запись.",
        );
      if (adding) {
        if (d.issues?.length)
          throw Error(d.message + " Исправь текст и повтори добавление.");
        append(d.exercises, text);
      } else {
        setStarted(Date.now());
        setOriginal(text.trim());
        setVoiceSource(transcript);
        setText("");
        setDraft({
          title: d.title,

          day: today(),
          exercises: planned(d.exercises),
        });
      }

      setNote(d.message);
      if (!adding) go("editor");
    });
  }
  function change(i: number, ex: Exercise) {
    if (
      error?.title ===
      (draft.exercises[i].name.trim() || "Упражнение " + (i + 1))
    )
      setError(null);
    setDraft({
      ...draft,
      exercises: draft.exercises.map((a, j) => (i === j ? ex : a)),
    });
  }
  function updateAlias(label: string, name?: string) {
    task("save", async () => {
      const names = await api<Alias[]>("aliases",
        name ? {label, target: exerciseKey(name)} : {label},
        undefined, name ? "POST" : "DELETE");
      setAliases(names);
      setAliasForm(false);
      setItems(await api<Saved[]>("workouts"));
    });
  }
  function save() {
    const payload = forHistory(draft);
    const checked = finishedWorkout.safeParse(payload);
    if (!checked.success) {
      setError(workoutProblem(checked.error, draft));
      const i = checked.error.issues[0].path[1];
      if (typeof i === "number")
        document
          .querySelectorAll(".exercise")
          [i]?.scrollIntoView({ block: "center" });
      return;
    }
    if (screen === "editor") {
      setDraft({ ...draft, duration: elapsed() });
      go("review");
      return;
    }
    task("save", async () => {
      const item = await api<Saved>("workouts", checked.data, key);
      setItems((rows) =>
        [item, ...rows.filter((w) => w.id !== item.id)].sort((a, b) =>
          b.day.localeCompare(a.day),
        ),
      );
      setText("");
      setDraft(fresh());
      setKey(crypto.randomUUID());
      setOriginal("");
      go("home");
    });
  }
  const back = () => {
    if (screen === "recording") {
      setMic(undefined);
      if (recordingFrom === "editor" || recordingFrom === "home") setAdding(false);
      go(recordingFrom);
    } else if (screen === "review") {
      setStarted(Date.now() - (draft.duration ?? 0) * 1000);
      go("editor");
    } else if (screen === "text" && adding) {
      setAdding(false);
      setText("");
      go("editor");
    } else if (screen === "editor") {
      setMinimized(true);
      go("home");
    } else if (screen === "result") go(changes ? "result" : from);
    else if (screen === "text" && text) {
      setConfirm(true);
    } else go("home");
  };
  const draftSource = (
    <Source
      voice={voiceSource}
      current={draft.exercises}
      value={original}
      onSave={(value, parsed) => {
        setOriginal(value);
        setText("");
        setMenu(-1);
        setNote(parsed.message);
        setDraft({
          ...draft,
          exercises: revisedExercises(draft.exercises, parsed.exercises),
        });
      }}
    />
  );
  const delayedJob = useDelayedLoading(busy === "mic" ? "" : busy);
  const waiting =
    refreshing &&
    (!loaded || (["history", "progress"].includes(screen) && !items.length));
  const slowData = useDelayedLoading(waiting && nav && !busy ? screen : "");
  if (delayedJob && delayedJob !== "check")
    return (
      <main key="pending" className="pendingScreen">
        <Skeleton view={delayedJob} />
      </main>
    );
  const h = new Date().getHours();
  const greeting =
    h < 6
      ? "Доброй ночи"
      : h < 12
        ? "Доброе утро"
        : h < 18
          ? "Добрый день"
          : "Добрый вечер";
  return (
    <main
      className={screen}
      inert={!!busy && busy !== "check"}
      aria-busy={!!busy}
    >
      {screen === "home" ? (
        <header className="greet">
          <img src="/morph-fit.svg" alt="Morph Fit" />
          <h1>{demoMode ? "Демодневник" : greeting + "!"}</h1>
        </header>
      ) : (
        <header>
          {nav && demoMode ? <span className="demoBadge">Демо</span> : nav || screen === "recording" ? (
            <span aria-hidden="true" />
          ) : (
            <button className="round" aria-label="Назад" onClick={back}>
              <ChevronLeft />
            </button>
          )}
          {screen === "editor" ? (
            <GrowingField
              className="workTitle"
              aria-label="Название тренировки"
              maxLength={64}
              value={draft.title}
              placeholder="Название тренировки"
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          ) : (
            <strong>
              {screen === "text" && adding
                ? "Добавить упражнение"
                : changes
                  ? "Редактирование"
                  : labels[screen]}
            </strong>
          )}
          {screen === "editor" && (
            <button
              className="round"
              disabled={draft.exercises.length >= 12}
              aria-label="Добавить вручную"
              onClick={() => setMenu("add")}
            >
              <Plus />
            </button>
          )}
          {screen === "editor" ? null : screen === "result" &&
            saved &&
            !changes ? (
            <WorkoutActions
              edit={() => {
                setError(null);
                setChanges(editFields(saved));
              }}
              remove={() => setConfirm(true)}
            />
          ) : screen === "review" ? (
            <button
              className="round danger"
              aria-label="Удалить"
              onClick={() => setConfirm(true)}
            >
              <Trash2 size={19} />
            </button>
          ) : (
            <span />
          )}
        </header>
      )}
      {screen === "home" && (
        <>
          {minimized ? (
            <section className="card activeWorkout">
              <small>Тренировка идёт</small>
              <h2>{draft.title.trim() || "Силовая тренировка"}</h2>
              <Live w={draft} started={started} />
              <button className="primary" onClick={() => go("editor")}>
                Продолжить
              </button>
            </section>
          ) : slowData && <Skeleton view="home" />}
          {!minimized && loaded &&
            (last ? (
              <section className="last">
                <button
                  className="card lastTop"
                  onClick={() => open(last, "home")}
                >
                  <span className="row">
                    <small>Последняя тренировка</small>
                  </span>
                  <h2>{last.title}</h2>
                  <span className="row">
                    <small>
                      {last.exercises.map((e) => e.name).join(" · ")}
                    </small>
                    <ArrowUpRight />
                  </span>
                </button>
                <Metrics w={last} />
              </section>
            ) : (
              <button className="card empty" onClick={() => start(example)}>
                <span className="row">
                  <small>Первая тренировка</small>
                  <ArrowUpRight size={21} />
                </span>
                <h2>Попробуй на примере</h2>
                <p>«Подтягивания 8, 7 и 6, последний подход тяжело»</p>
              </button>
            ))}
          {(!minimized || draft.exercises.length < 12) && <section className="hero">
            <Wave />
            <h2>{minimized ? "Дополнить тренировку…" : "Записать тренировку…"}</h2>
            <div className="actions">
              <button
                aria-label="Ввод текстом"
                className="round"
                onClick={() => start()}
              >
                <MessageSquareText />
              </button>
              <button
                aria-label="Голосовой ввод"
                className="round big"
                onClick={() => {
                  start("", true);
                }}
              >
                <Mic size={29} />
              </button>
              <button
                aria-label="Ввести вручную"
                className="round"
                onClick={() => {
                  if (minimized) return manual(true);
                  start();
                  manual();
                }}
              >
                <Plus />
              </button>
            </div>
          </section>}
        </>
      )}
      {screen === "recording" && (
        <section className="rec">
          <small>Дальше можно исправить запись</small>
          <div>
            <Wave meter={mic?.meter} />
            <h1>{clock(seconds)}</h1>
            <p>До 2 минут · Назови упражнения, вес и повторы</p>
          </div>
          <div className="actions">
            <button
              className="round"
              aria-label="Ввод текстом"
              onClick={() => {
                setMic(undefined);
                go("text");
              }}
            >
              <Keyboard />
            </button>
            <button
              className="round big"
              aria-label="Остановить запись"
              onClick={finish}
            >
              {busy === "voice" ? (
                <Check size={26} />
              ) : (
                <Square size={22} fill="white" />
              )}
            </button>
            <button
              className="round"
              aria-label="Отменить запись"
              onClick={back}
            >
              <X />
            </button>
          </div>
        </section>
      )}
      {screen === "text" && (
        <>
          <label className="paper">
            <span className="row">
              <small>{transcript ? "Расшифровка" : "Текст записи"}</small>
              <button aria-label="Диктовать" onClick={listen} className="round">
                <Mic size={20} />
              </button>
            </span>
            <textarea
              maxLength={6000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Например, жим лёжа 60 кг 3 по 8"
              aria-label="Текст записи"
              autoFocus
            />
          </label>
          <h3>Примеры записи</h3>
          <div className="chips">
            {entryExamples.map(([name, data]) => (
              <button
                key={name}
                onClick={() =>
                  setText((v) =>
                    [v, name + " " + data].filter(Boolean).join(". "),
                  )
                }
              >
                <span>{name}</span>
                <span>{data}</span>
              </button>
            ))}
          </div>
          <p className="hint">
            {waiting
              ? null
              : status.configured
                ? transcript
                  ? "Аудио останется на устройстве"
                  : "Отправим текст в GigaChat, чтобы выделить упражнения и подходы."
                : "Попробуй один из примеров или заполни тренировку вручную."}
          </p>
          <div className="push" />
          <button className="secondary" onClick={() => manual(adding)}>
            Заполнить вручную
          </button>
          <button
            className="primary"
            disabled={!text.trim() || !!busy}
            onClick={parse}
          >
            {adding ? "Добавить в тренировку" : "Структурировать запись"}
          </button>
        </>
      )}
      {screen === "editor" && (
        <>
          <div className="liveBar">
            <Live w={draft} started={started} />
          </div>
          {note && (
            <p className="notice" role="alert">
              <ProblemText title="Проверь запись" message={note} />
            </p>
          )}
          {draftSource}
          {draft.exercises.map((ex, i) => (
            <section className="card exercise" key={i}>
              {menu === i ? (
                <ExerciseChoice
                  aliases={aliases}
                  name={ex.name}
                  close={() => setMenu(-1)}
                  save={(name) => {
                    const prior = ex.suggestedAlias ??
                      (exerciseKey(ex.name).startsWith("custom:") ? ex.name : undefined);
                    change(i, { ...ex, name, exerciseId: undefined,
                      suggestedAlias: exactName(name) ? prior : undefined });
                    setMenu(-1);
                  }}
                />
              ) : (
                <div className="row">
                  <span>{i + 1}</span>
                  {ex.name.trim() ? (
                    <h3 className="exerciseName">{ex.name}</h3>
                  ) : (
                    <button className="exerciseName" onClick={() => setMenu(i)}>
                      Выбрать упражнение
                    </button>
                  )}
                  <WorkoutActions
                    exercise
                    noteAction={{
                      hasNote: Boolean(ex.note.trim()),
                      run: () => {
                        if (!ex.note.trim()) return setCommentIndex(i);
                        setCommentIndex(null);
                        change(i, { ...ex, noteEdited: true, note: "" });
                      },
                    }}
                    edit={() => setMenu(i)}
                    remove={() => {
                      setMenu(-1);
                      setError(null);
                      const remaining = draft.exercises.filter(
                        (_, k) => k !== i,
                      );
                      setDraft({
                        ...draft,
                        exercises: remaining.length ? remaining : [blank()],
                      });
                    }}
                  />
                </div>
              )}
              {ex.suggestedAlias && exactName(ex.name) &&
                !aliases.some(a => a.label === fold(ex.suggestedAlias!)) && (
                <button className="rememberAlias" disabled={!!busy}
                  onClick={() => updateAlias(ex.suggestedAlias!, ex.name)}>
                  Запомнить «{ex.suggestedAlias}» как «{ex.name}»
                </button>
              )}
              <Benchmarks e={ex} w={draft} items={items} />
              <div className="sets captions">
                <small>Подход</small>
                <small>Вес, кг</small>
                <small>Повторы</small>
              </div>
              {ex.sets.map((s, j) => (
                <SwipeSet key={j} number={j + 1} checked={s.done !== false}
                  remove={() => {
                    setError(null);
                    change(i, {
                      ...ex,
                      sets: ex.sets.length === 1
                        ? [{ kg: null, reps: null, done: false, kgEdited: true, repsEdited: true }]
                        : ex.sets.filter((_, k) => k !== j),
                    });
                  }}
                >
                  <span>{j + 1}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="500"
                    step="any"
                    aria-label={"Вес " + (j + 1)}
                    placeholder="—"
                    value={s.kg ?? ""}
                    onChange={(e) =>
                      change(i, {
                        ...ex,
                        sets: ex.sets.map((v, k) =>
                          j === k
                            ? {
                                ...v,
                                kgEdited: true,
                                kg:
                                  e.target.value === ""
                                    ? null
                                    : Number(e.target.value),
                              }
                            : v,
                        ),
                      })
                    }
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="200"
                    aria-label={"Повторы " + (j + 1)}
                    placeholder="—"
                    value={s.reps ?? ""}
                    onChange={(e) =>
                      change(i, {
                        ...ex,
                        sets: ex.sets.map((v, k) =>
                          j === k
                            ? {
                                ...v,
                                repsEdited: true,
                                reps:
                                  e.target.value === ""
                                    ? null
                                    : Number(e.target.value),
                                done:
                                  validReps(Number(e.target.value)) &&
                                  v.done === true,
                              }
                            : v,
                        ),
                      })
                    }
                  />
                  <button
                    className="toggle"
                    aria-label={"Выполнен подход " + (j + 1)}
                    aria-pressed={s.done !== false}
                    onClick={(event) => {
                      if (!validReps(s.reps)) {
                        (
                          event.currentTarget
                            .previousElementSibling as HTMLInputElement
                        )?.focus();
                        setError(repsProblem(ex, i, j));
                        return;
                      }
                      change(i, {
                        ...ex,
                        sets: ex.sets.map((v, k) =>
                          k === j ? { ...v, done: s.done === false } : v,
                        ),
                      });
                    }}
                  >
                    <span>{s.done !== false && <Check size={18} />}</span>
                  </button>
                </SwipeSet>
              ))}
              <ExerciseTotals ex={ex} />
              {(ex.note.trim() || commentIndex === i) && (
                <label className="exerciseNote">
                  <small>Заметка</small>
                  <GrowingField multiline
                    className="comment"
                    placeholder="Например: взять хват уже"
                    maxLength={250}
                    value={ex.note}
                    autoFocus={commentIndex === i}
                    onFocus={(e) => {
                      setCommentIndex(i);
                      e.currentTarget.scrollIntoView({ block: "nearest" });
                    }}
                    onBlur={() => setCommentIndex(null)}
                    onChange={(e) =>
                      change(i, { ...ex, noteEdited: true, note: e.target.value })
                    }
                  />
                </label>
              )}
              <button
                className="add"
                disabled={ex.sets.length >= 20}
                onClick={() =>
                  change(i, {
                    ...ex,
                    sets: [
                      ...ex.sets,
                      { ...ex.sets[ex.sets.length - 1], done: false },
                    ],
                  })
                }
              >
                <Plus size={16} />
                Добавить подход
              </button>
            </section>
          ))}
          {menu === "add" ? (
            <section className="card">
              <ExerciseChoice
                aliases={aliases}
                name=""
                close={() => setMenu(-1)}
                save={(name) => append([{ ...blank(), name }])}
              />
            </section>
          ) : (
            <button
              className="addExercise"
              disabled={draft.exercises.length >= 12}
              onClick={() => setMenu("add")}
            >
              <Plus size={18} />
              Добавить упражнение
            </button>
          )}
          <div className="row finish">
            <button className="secondary" onClick={() => setConfirm(true)}>
              <Trash2 size={16} aria-hidden="true" /> Удалить
            </button>
            <button className="primary" onClick={save}>
              <Check size={18} aria-hidden="true" /> Завершить
            </button>
          </div>
          {draft.exercises.length < 12 ? (
            <div className="row dock">
              <button onClick={() => extend(false)}>Дополнить запись…</button>
              <button
                className="round"
                aria-label="Добавить упражнение голосом"
                onClick={() => extend(true)}
              >
                <Mic />
              </button>
            </div>
          ) : (
            <small>Добавлено 12 из 12 упражнений</small>
          )}
        </>
      )}
      {screen === "progress" && (
        <>
          {slowData && <Skeleton view="progress" />}
          {loadFailed && (
            <section className="card">
              <h3>Не удалось обновить прогресс</h3>
              {items.length > 0 && (
                <small>Показаны данные последней загрузки.</small>
              )}
              <button
                className="secondary"
                onClick={() => {
                  setError(null);
                  load().catch(() => {});
                }}
              >
                Повторить
              </button>
            </section>
          )}
          {!waiting && loaded && (!loadFailed || items.length > 0) && (
            <Progress demo={demoMode} request={api} items={items} start={() => start()} />
          )}
        </>
      )}
      {screen === "history" && (
        <>
          {loaded && !waiting && (
            <HistoryCalendar
              items={items}
              today={today()}
              filter={historyFilter}
              onChange={setHistoryFilter}
            />
          )}
          <div className="row">
            <h2 aria-live="polite">
              {historyFilter.day ? fmt(historyFilter.day) : "Тренировки"}
            </h2>
            {historyFilter.day && (
              <button
                className="clearDate"
                onClick={() => setHistoryFilter({ month: historyFilter.month })}
              >
                Показать все
                <X size={15} />
              </button>
            )}
            <button
              className="round"
              onClick={() => start()}
              aria-label={minimized ? "Продолжить тренировку" : "Добавить тренировку"}
            >
              <Plus />
            </button>
          </div>
          {slowData && <Skeleton view="history" />}
          {items.length === 0 && loaded && !waiting && (
            <div className="card">
              <CalendarDays />
              <h3>Здесь появятся тренировки</h3>
              <p>Запиши первую, чтобы возвращаться к своим результатам.</p>
              <button className="secondary" onClick={() => start()}>
                {minimized ? "Продолжить тренировку" : "Начать запись"}
              </button>
            </div>
          )}
          {items.length > 0 &&
            historyFilter.day &&
            !items.some((item) => item.day === historyFilter.day) && (
              <p className="dayEmpty" role="status">
                В этот день тренировок не было
              </p>
            )}
          {items
            .filter(
              (item) => !historyFilter.day || item.day === historyFilter.day,
            )
            .map((item) => (
              <button
                key={item.id}
                className="card row entry"
                onClick={() => open(item, "history")}
              >
                <div>
                  <small>
                    {fmt(item.day)} {item.day.slice(0, 4)}
                  </small>
                  <h3>{item.title}</h3>
                  <small>{item.exercises.map((e) => e.name).join(" · ")}</small>
                </div>
                <ChevronRight size={20} />
              </button>
            ))}
        </>
      )}
      {screen === "review" && (
        <>
          <Summary w={draft} items={items} update={setDraft} />
          <button className="primary sticky" onClick={save} disabled={!!busy}>
            Сохранить
          </button>
        </>
      )}
      {screen === "result" &&
        saved &&
        (changes ? (
          <form
            className="editWorkout"
            onSubmit={(ev) => {
              ev.preventDefault();
              const title = changes.title.trim();
              if (!title)
                return setError({
                  title: "Название тренировки",
                  message: "Введи название тренировки.",
                });
              const duration = durationSeconds(changes.time);
              if (duration === null)
                return setError({
                  title: "Длительность",
                  message: "Проверь часы, минуты и секунды.",
                });
              const patch = {
                title,
                comment: changes.comment.trim(),
                duration: changes.time.some(Boolean) ? duration : undefined,
              };
              if (patch.duration === undefined && saved.duration !== undefined)
                return setError({
                  title: "Длительность",
                  message: "Введи время тренировки.",
                });
              task("save", async () => {
                const updated = await api<Saved>(
                  "workouts/" + saved.id,
                  patch,
                  undefined,
                  "PATCH",
                );
                setItems((rows) =>
                  rows.map((w) => (w.id === updated.id ? updated : w)),
                );
                setSaved(updated);
                go("result");
              });
            }}
          >
            <section className="card">
              <label>
                <small>Название тренировки</small>
                <GrowingField
                  autoFocus
                  maxLength={64}
                  value={changes.title}
                  onChange={(ev) =>
                    setChanges({ ...changes, title: ev.target.value })
                  }
                />
              </label>
              <DurationFields time={changes.time} onChange={(time) => setChanges({...changes, time})} />
              <label>
                <small>Заметка к тренировке</small>
                <GrowingField multiline
                  className="comment"
                  maxLength={500}
                  placeholder="Как прошла тренировка?"
                  value={changes.comment}
                  onChange={(ev) =>
                    setChanges({ ...changes, comment: ev.target.value })
                  }
                />
              </label>
            </section>
            <div className="row">
              <button type="button" className="secondary" onClick={back}>
                Отмена
              </button>
              <button type="submit" className="primary">
                Сохранить
              </button>
            </div>
          </form>
        ) : (
          <Summary w={saved} items={items} />
        ))}
      {screen === "settings" && slowData && <Skeleton view="settings" />}
      {screen === "settings" && !waiting && (
        <>
          <section className="card diaryMode">
            <h2>{demoMode ? "Личный дневник" : "Демо-дневник"}</h2>
            <small>{demoMode ? "Вернись к своим тренировкам. Записи демо-дневника останутся отдельно." : "Посмотри прогресс на примере трёх месяцев тренировок. Твои записи останутся отдельно."}</small>
            <button className="primary" onClick={()=>window.location.replace(demoMode ? "/" : "/?demo=1")}>
              {demoMode ? "Перейти на личный дневник" : "Перейти на демо-дневник"}
            </button>
          </section>
          <section className="card">
            <div className="row">
              <h2>Разбор с GigaChat</h2>
              <ShieldCheck />
            </div>
            <p>{status.configured ? "Включён" : "Выключен"}</p>
            <small>
              {status.configured
                ? "При разборе GigaChat получает весь текст записи или расшифровки и предварительный разбор. Аудио остаётся на компьютере."
                : "Дневник разбирает простые записи на компьютере. Если что-то останется непонятным, ты сможешь заполнить подходы вручную."}
            </small>
            {status.configured &&
              (delayedJob === "check" ? (
                <Skeleton view="check" />
              ) : (
                <button
                  className="secondary"
                  disabled={busy === "check"}
                  onClick={() =>
                    task("check", async () => {
                      setCheck("");
                      const r = await api<{ ok: boolean; message: string }>(
                        "check",
                        {},
                      );
                      if (!r.ok)
                        throw Error(
                          "Сейчас разбор с GigaChat недоступен. Попробуй позже.",
                        );
                      setCheck("Подключение работает");
                      await load();
                    })
                  }
                >
                  Проверить подключение
                </button>
              ))}
            {status.configured && busy !== "check" && check && (
              <p role="status">{check}</p>
            )}
          </section>
          <section className="card">
            <div className="row">
              <h2>Распознавание речи</h2>
              <AudioLines />
            </div>
            <p>{status.voice ? "Доступно" : "Недоступно"}</p>
            <small>
              {status.voice
                ? "Говори до 2 минут. Дневник распознаёт речь на этом компьютере и не сохраняет аудио."
                : "На этом компьютере пока нельзя записать тренировку голосом. Введи её текстом или добавь упражнения вручную."}
            </small>
          </section>
          <section className="card">
              <h2>Мои названия</h2>
              <small>Свяжи своё название с упражнением из справочника. Прогресс объединит результаты и в прошлых тренировках.</small>
              {aliases.map(a => (
                <div className="row" key={a.label}>
                  <span className="aliasPair">{a.label} → {a.name}</span>
                  <button className="round" disabled={!!busy}
                    aria-label={"Забыть название " + a.label}
                    onClick={() => updateAlias(a.label)}>
                    <X size={18} />
                  </button>
                </div>
              ))}
              {aliasForm ? (
                <form className="aliasForm" onSubmit={event => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  updateAlias(String(form.get("label")), String(form.get("exercise")));
                }}>
                  <GrowingField name="label" aria-label="Своё название" placeholder="Своё название" required minLength={2} maxLength={80} />
                  <select name="exercise" aria-label="Упражнение из справочника" required defaultValue="">
                    <option value="" disabled>Выбери упражнение</option>
                    {catalog.map(e => <option key={e.id}>{e.name}</option>)}
                  </select>
                  <div className="row">
                    <button type="button" className="secondary" onClick={() => setAliasForm(false)}>Отмена</button>
                    <button type="submit" className="primary" disabled={!!busy}>Запомнить</button>
                  </div>
                </form>
              ) : (
                <button className="secondary" onClick={() => setAliasForm(true)}>
                  <Plus size={18} /> Добавить название
                </button>
              )}
          </section>
          <section className="card">
            <h2>Мой дневник</h2>
            <p>Сохранено тренировок · {items.length}</p>
            <small>
              История хранится на этом компьютере. Чтобы удалить запись, открой
              её в истории и выбери «Удалить тренировку» в меню с тремя точками.
            </small>
          </section>
          <a href="/readme.txt" target="_blank" rel="noreferrer">
            Шрифт Feature Mono · Анастасия Врублевская
          </a>
        </>
      )}
      {nav && (
        <nav>
          {(
            [
              ["home", House],
              ["history", History],
              ["progress", ChartNoAxesCombined],
              ["settings", Settings2],
            ] as const
          ).map(([id, Icon]) => (
            <button
              key={id}
              title={labels[id]}
              aria-label={labels[id]}
              aria-current={screen === id ? "page" : undefined}
              onClick={() => {
                if (id === "history") {
                  historyScroll.current = 0;
                  setHistoryFilter({ month: today().slice(0, 7) });
                }
                go(id);
                load().catch((e) => {
                  if (id !== "progress")
                    setError({
                      title: "Загрузка дневника",
                      message: e.message,
                    });
                });
              }}
            >
              <Icon size={22} />
              {screen === id && <span>{labels[id]}</span>}
            </button>
          ))}
        </nav>
      )}

      {error && (
        <div className="error" role="alert" onClick={() => setError(null)}>
          <ProblemText {...error} />
          <button
            type="button"
            aria-label="Закрыть сообщение"
            onClick={() => setError(null)}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {confirm && (
        <div className="veil">
          <section className="card" role="dialog">
            <h3>
              {screen === "text" ? "Закрыть без сохранения?" : "Удалить тренировку?"}
            </h3>
            <p>
              {screen === "text"
                ? "Текст записи не сохранится."
                : screen === "result"
                  ? "Тренировка исчезнет из истории. Восстановить её не получится."
                  : "Тренировка не сохранится в истории. Все введённые данные этой тренировки будут потеряны."}
            </p>
            <button
              className="secondary danger"
              onClick={() => {
                setConfirm(false);
                if (screen === "result" && saved)
                  task("delete", async () => {
                    await api(
                      "workouts/" + saved.id,
                      undefined,
                      undefined,
                      "DELETE",
                    );
                    setItems(items.filter((w) => w.id !== saved.id));
                    go("history");
                  });
                else {
                  setText("");
                  go("home");
                }
              }}
            >
              {screen === "text" ? "Закрыть" : "Удалить"}
            </button>
            <button className="primary" onClick={() => setConfirm(false)}>
              Отмена
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
const root = document.getElementById("root")!;
// Keep the frame and top-layer source dialog at the same positive scale.
function fitFrame() {
  const scale = Math.min(1, Math.max(1, window.innerHeight - 24) / 874);
  document.documentElement.style.setProperty("--frame-scale", String(scale));
}
fitFrame();
window.addEventListener("resize", fitFrame);
enableMouseGestures(root);
createRoot(root).render(<App />);
