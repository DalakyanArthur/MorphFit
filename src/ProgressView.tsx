import { useListFade } from "./useListFade";
import { insightCards } from "./insightCards";
import { GrowingField } from "./GrowingField";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  CircleAlert,
  Info,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  Trophy,
  X,
} from "lucide-react";
import { type Saved, performanceLines, today } from "./domain";
import { exerciseKey, catalog } from "./catalog";
import { muscles } from "./muscles";
import {
  buildHistory,
  summary,
  windowFor,
  bins,
  periods,
  metrics,
  exerciseMetrics,
  recordNames,
  exerciseSummary,
  delta,
  breakdown,
  shift,
  type Period,
  type Metric,
  type Point,
  type Mode,
  type Session,
  type Achievement,
} from "./progress";
import "./progress.css";

const format = (n: number) =>
  n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const date = (day: string, year = false) =>
  new Date(day + "T12:00:00")
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
      ...(year ? { year: "numeric" } : {}),
    })
    .replace(/ г\.$/, "");
const interval = (a: string, b: string) =>
  a === b
    ? date(a, true)
    : date(a, a.slice(0, 4) !== b.slice(0, 4)) + " — " + date(b, true);
function amount(v: number | null, unit: string) {
  if (v === null) return "—";
  if (unit !== "с") return format(v) + (unit ? " " + unit : "");
  return [
    Math.floor(v / 3600) ? Math.floor(v / 3600) + " ч" : "",
    Math.floor(v / 60) % 60 ? (Math.floor(v / 60) % 60) + " мин" : "",
    v % 60 || !v ? (v % 60) + " с" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
function Change({
  change,
  unit,
}: {
  change: ReturnType<typeof delta>;
  unit: string;
}) {
  if (!change) return <small>Недостаточно данных для сравнения</small>;
  const sign = change.value > 0 ? "+" : change.value < 0 ? "−" : "";
  return (
    <span
      className={
        "pChange " +
        (change.value > 0 ? "gain" : change.value < 0 ? "loss" : "")
      }
    >
      {sign}
      {amount(Math.abs(change.value), unit)}
      {change.pct !== null
        ? " · " + sign + format(Math.abs(change.pct)) + "%"
        : ""}
    </span>
  );
}
function Picker({
  label,
  value,
  options,
  choose,
  disabled = false,
  search = false,
  right = false,
}: {
  label: string;
  value: string;
  options: string[];
  choose: (s: string) => void;
  disabled?: boolean;
  search?: boolean;
  right?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, toggle] = useState(false);
  const [query, filter] = useState("");
  const results = useListFade(open && search ? query : null);
  useEffect(() => {
    if (!open) return;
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
    ref.current?.querySelector(".pMenu")?.scrollIntoView({ block: "nearest" });
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const q = query.trim().toLowerCase().replaceAll("ё", "е");
  const matches = options.filter(
    (n) =>
      !q ||
      n.toLowerCase().replaceAll("ё", "е").includes(q) ||
      (search &&
        catalog
          .find((c) => c.name === n)
          ?.aliases.some((a) =>
            a.toLowerCase().replaceAll("ё", "е").includes(q),
          )),
  );
  return (
    <div
      ref={ref}
      className={
        "pPicker" + (right ? " right" : "") + (search ? " search" : "")
      }
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          toggle(false);
      }}
    >
      <button
        className="pTrigger"
        aria-label={label}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          filter("");
          toggle(!open);
        }}
      >
        <span>{value}</span>
        {!disabled && <ChevronDown size={16} />}
      </button>
      {open && (
        <div className="workoutMenu pMenu">
          {search && (
            <GrowingField
              autoFocus
              role="searchbox"
              maxLength={80}
              placeholder="Найти упражнение"
              aria-label="Поиск упражнения"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          )}
          <div ref={search ? results : undefined} className={search ? "exerciseResults" : undefined}>
          {matches.map((n) => (
            <button
              key={n}
              aria-pressed={n === value}
              onClick={() => {
                choose(n);
                toggle(false);
                ref.current?.querySelector("button")?.focus();
              }}
            >
              {n}
              {n === value && <Check size={16} />}
            </button>
          ))}
          {!matches.length && <p>Упражнение не найдено</p>}
          </div>
        </div>
      )}
    </div>
  );
}
function Chart({
  points,
  unit,
  session = false,
}: {
  points: Point[];
  unit: string;
  session?: boolean;
}) {
  const [active, set] = useState<number | null>(null);
  const valid = points.filter((p) => p.value !== null);
  if (!valid.length)
    return <div className="pNoChart">Нет данных для этого показателя</div>;
  const peak = valid.reduce((max, p) => Math.max(max, p.value!), 0);
  const order = 10 ** Math.floor(Math.log10(peak || 1));
  const scale = Math.max(1, (Math.ceil((peak / order) * 2) * order) / 2);
  const selected = active === null ? null : points[active];
  const last = points.length - 1;
  const labels = [
    ...new Set(points.length > 3 ? [0, Math.floor(last / 2), last] : [0, last]),
  ];
  const axis = (v: number) =>
    unit === "с"
      ? amount(v, "с")
      : v >= 10000
        ? format(v / 1000) + " тыс."
        : format(v);
  function inspect(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.max(
      0,
      Math.min(
        last,
        Math.floor(((e.clientX - rect.x) * points.length) / rect.width),
      ),
    );
    // Touch targets stay usable even when day columns are narrower than a fingertip.
    if (points[i].value === null && e.pointerType === "touch") {
      const near = points.reduce(
        (best, p, j) =>
          p.value !== null && Math.abs(j - i) < Math.abs(best - i) ? j : best,
        Infinity,
      );
      if ((Math.abs(near - i) * rect.width) / points.length <= 14) {
        set(near);
        return;
      }
    }
    set(i);
  }
  return (
    <div className="pChart">
      <div aria-live="polite" className="pTip">
        {selected ? (
          <>
            <span>{interval(selected.day, selected.end ?? selected.day)}</span>
            {selected.value === null ? (
              <span>Нет данных</span>
            ) : (
              <b>{amount(selected.value, unit)}</b>
            )}
          </>
        ) : (
          <span>
            {session
              ? "По тренировкам"
              : points[0].day === points[0].end
                ? "По дням"
                : points.length > 1 && points[1].day.endsWith("-01")
                  ? "По месяцам"
                  : "По неделям"}
          </span>
        )}
      </div>
      <div className="pGraph">
        <div className="pAxis">
          {[scale, ...(scale % 2 === 0 ? [scale / 2] : []), 0].map((v) => (
            <span key={v}>{axis(v)}</span>
          ))}
        </div>
        <div
          className="pPlot"
          role="slider"
          aria-label="Значения графика"
          aria-valuemin={1}
          aria-valuemax={points.length}
          aria-valuenow={(active ?? 0) + 1}
          aria-valuetext={
            selected
              ? interval(selected.day, selected.end ?? selected.day) +
                " " +
                amount(selected.value, unit)
              : "Выбери дату"
          }
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              set(
                active === null
                  ? 0
                  : Math.min(
                      last,
                      Math.max(0, active + (e.key === "ArrowRight" ? 1 : -1)),
                    ),
              );
            }
            if (e.key === "Escape") set(null);
          }}
          onPointerDown={inspect}
          onPointerMove={inspect}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") set(null);
          }}
        >
          {points.map((p, i) => (
            <div key={i} className={i === active ? "highlight" : ""}>
              {p.value !== null &&
                (p.value === 0 ? (
                  <i
                    className="pDot"
                    style={{ bottom: (100 * p.value) / scale + "%" }}
                  />
                ) : (
                  <i style={{ height: (100 * p.value) / scale + "%" }} />
                ))}
            </div>
          ))}
        </div>
        <div className="pTicks">
          {labels.map((i) => (
            <span key={i}>
              {date(
                i === last && last > 0
                  ? (points[i].end ?? points[i].day)
                  : points[i].day,
                points[0].day.slice(0, 4) !== points[last].day.slice(0, 4),
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
type Range = ReturnType<typeof windowFor>;
function ExercisePanel({ rows, range }: { rows: Session[]; range: Range }) {
  const last = rows.at(-1)!;
  const weights = [
    ...new Set(rows.flatMap((r) => [...r.byWeight.keys()])),
  ].sort((a, b) => (b ?? 0) - (a ?? 0));
  const [kg, pick] = useState(last.working);
  const [mode, select] = useState<Mode>(
    last.working === null ? "reps" : "working",
  );
  const weighted = weights.some((w) => w !== null);
  const modes = (Object.keys(exerciseMetrics) as Mode[]).filter(
    (m) =>
      m === "reps" ||
      (weighted && (m !== "estimate" || rows.some((r) => r.estimate !== null))),
  );
  const weightLabel = (w: number | null) =>
    w === null ? "Без веса" : amount(w, "кг");
  const unit = mode === "reps" ? "повт." : "кг";
  const { points, latest, change, record, best, maxReps, estimate } =
    exerciseSummary(rows, range, mode, kg);
  return (
    <>
      <div className="pControls">
        <Picker
          label="Показатель упражнения"
          value={exerciseMetrics[mode]}
          options={modes.map((m) => exerciseMetrics[m])}
          choose={(v) => select(modes.find((m) => exerciseMetrics[m] === v)!)}
          disabled={modes.length === 1}
        />
        {mode === "reps" && (
          <Picker
            right
            label="Вес для повторений"
            value={weightLabel(kg)}
            options={weights.map(weightLabel)}
            choose={(v) => pick(weights.find((w) => weightLabel(w) === v)!)}
            disabled={weights.length === 1}
          />
        )}
      </div>
      <small>{interval(range.start, range.end)}</small>
      {latest && (
        <div className="pReading">
          <b>
            {mode === "estimate" ? "≈ " : ""}
            {amount(latest.value, unit)}
          </b>
          <small>{date(latest.day, true)}</small>
        </div>
      )}
      <Chart
        key={mode + kg + range.start + points.length}
        points={points}
        unit={unit}
        session
      />
      {weighted && (
        <div className="pLine">
          <small>Изменение рабочего веса</small>
          {change?.value === 0 ? (
            <span className="pSame">Без изменений</span>
          ) : (
            <Change change={change} unit="кг" />
          )}
        </div>
      )}
      <div className="pDivider">
        <h3>Последняя тренировка</h3>
        <small>{date(last.day, true)}</small>
      </div>
      {weighted && (
        <div className="pLine">
          <small>Рабочий вес</small>
          <b>{amount(last.working, "кг")}</b>
        </div>
      )}
      <div className="pSets">
        {performanceLines(last.sets).map((s, i) => (
          <b key={i}>{s}</b>
        ))}
      </div>
      <div className="pDivider">
        <h3>За всё время</h3>
      </div>
      {[
        ["Лучший подход", performanceLines([best])[0]],
        ...(weighted ? [["Максимальный вес", amount(best.kg, "кг")]] : []),
        ["Макс. повторений · " + weightLabel(kg), amount(maxReps, "повт.")],
        ...(modes.includes("estimate")
          ? [["Расчётный 1ПМ", "≈ " + amount(estimate, "кг")]]
          : []),
        ["Последний рекорд", record ? date(record.day, true) : "—"],
      ].map(([label, v]) => (
        <div key={label} className="pLine">
          <small>{label}</small>
          <b>{v}</b>
        </div>
      ))}
      {weighted && (
        <details className="pHow">
          <summary className="disclosure">
            Как считаются показатели
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <p>
            Рабочий вес — вес, с которым ты выполнил больше всего подходов за
            тренировку. Если подходов поровну, выбираем больший вес.
          </p>
          <p>
            Изменение рабочего веса — разница между последней и первой
            тренировками с указанным весом за выбранный период.
          </p>
          <p>
            Лучший подход — подход с максимальным весом. При одинаковом весе
            выбираем тот, где больше повторений.
          </p>
          <p>
            Расчётный 1ПМ — оценка веса на одно повторение. Для подходов от 1 до
            10 повторений используем формулу Бжицки «вес × 36 / (37 − повторы)».
            Для упражнений с собственным весом 1ПМ не рассчитываем.
          </p>
        </details>
      )}
    </>
  );
}

function Awards({ rows }: { rows: Achievement[] }) {
  const [expanded, show] = useState(false);
  if (!rows.length)
    return (
      <small>
        Новых рекордов за период нет. Первый результат служит точкой отсчёта.
      </small>
    );
  return (
    <>
      {rows.slice(0, expanded ? undefined : 3).map((r, i) => {
        const unit = r.kind === "reps" ? "повт." : "кг";
        return (
          <div key={i} className="pAward">
            <Trophy size={19} />
            <div>
              <div className="pLine">
                <strong>{r.name}</strong>
                <small>{date(r.day, true)}</small>
              </div>
              <small>
                {recordNames[r.kind]}
                {r.kind === "reps"
                  ? r.kg
                    ? " · " + amount(r.kg, "кг")
                    : " без веса"
                  : ""}
              </small>
              <div className="pRecord">
                <s>{amount(r.before, unit)}</s>
                <ChevronRight size={14} />
                <b>
                  {r.kind === "estimate" ? "≈ " : ""}
                  {amount(r.value, unit)}
                </b>
              </div>
            </div>
          </div>
        );
      })}
      {rows.length > 3 && (
        <button className="pMore" onClick={() => show(!expanded)}>
          {expanded ? "Свернуть" : "Все рекорды · " + rows.length}
        </button>
      )}
    </>
  );
}
import type { AnalysisState } from "./analysisTypes";
import { useDelayedLoading } from "./skeleton";
type RequestAnalysis = (
  url: string,
  body?: { period: Period },
) => Promise<AnalysisState>;

function AnalysisCard({
  initial,
  period,
  range,
  request,
  items,
}: {
  initial?: { value?: AnalysisState; pending: Promise<AnalysisState> };
  period: Period;
  range: ReturnType<typeof windowFor>;
  request: RequestAnalysis;
  items: Saved[];
}) {
  const [state, set] = useState<AnalysisState | undefined>(initial?.value);
  const prepared = useRef(initial);
  const [busy, wait] = useState(false);
  const [info, showInfo] = useState(false);
  const [expanded, expand] = useState(false);
  const [failed, fail] = useState(false);
  const delayed = useDelayedLoading(busy ? "analysis" : "");
  const serial = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  async function load(generate = false, pending?: Promise<AnalysisState>) {
    const id = ++serial.current;
    window.clearTimeout(timer.current);
    fail(false);
    if (generate) wait(true);
    try {
      const next = await (generate
        ? request("analysis", { period })
        : pending ?? request("analysis?period=" + encodeURIComponent(period)));
      if (id !== serial.current) return;
      set(next);
      wait(!!next.running);
      if (next.running) timer.current = window.setTimeout(() => load(), 3000);
    } catch {
      if (id === serial.current) {
        fail(true);
        wait(false);
      }
    }
  }
  useEffect(() => {
    if (!prepared.current?.value || prepared.current.value.running)
      load(false, prepared.current?.pending);
    prepared.current = undefined;
    return () => {
      serial.current++;
      window.clearTimeout(timer.current);
    };
  }, [items, period, range.end]);
  const result = state?.result;
  const cards = result?.insights ?? state?.localCards ?? [];
  const warning = failed || state?.limited || state?.error;
  const message = failed
    ? "Не удалось получить анализ. Проверь подключение."
    : busy
      ? ""
      : state?.limited
        ? state.external
          ? "Сервис временно ограничил запросы. Попробуй позже."
          : "Лимит анализов на сегодня исчерпан. Попробуй завтра."
        : state?.error ||
          (state && !state.enough
            ? "Пока нет устойчивых закономерностей. Попробуй выбрать период с несколькими похожими тренировками."
            : state && !state.configured && (!result || state.stale)
              ? "Для анализа нужен подключённый GigaChat."
              : "");
  return (
    <section className="card pCard aiCard" aria-busy={busy}>
      <div className="aiHeading">
        <Sparkles size={21} aria-hidden="true" />
        <h2>AI-аналитика</h2>
        <button aria-label="Как работает AI-аналитика" aria-expanded={info}
          onClick={() => showInfo(!info)}>
          <Info size={18} />
        </button>
      </div>
      {info && <p className="aiInfo">Когда ты запускаешь анализ, GigaChat получает сводные показатели за выбранный период и данные для сравнения. Заметки, аудио и исходный текст остаются на устройстве.</p>}
      <small className="aiMuted">{interval(range.start, range.end)}</small>
      {state && (
        <div className="pLine">
          <span>Дней с тренировками</span>
          <b>{state.days}</b>
        </div>
      )}
      {state?.stale && <strong>Данные изменились · прошлый анализ</strong>}
      {cards.length > 0 ? (
        <>
          {result && <small>
            Анализ от {date(result.created.slice(0, 10), true)}
            {state?.stale && " за " + interval(result.start, result.end)}
          </small>}
          {insightCards(cards).slice(0, expanded ? undefined : 1).map((v, i) => (
            <article key={i}>
              <div className="insightTopic">{v.explanation ? v.topic : "По данным дневника"}<span>{i+1} / {cards.length}</span></div>
              <h3>{v.title}</h3>
              <p>{v.explanation || v.finding}</p>
              {v.recommendation && <div className="insightStep">
                <strong>Следующий шаг</strong>
                <p>{v.recommendation}</p>
              </div>}
              <div className="pHow">
                {v.explanation && <>
                  <strong>Чем подтверждено</strong>
                  <p>{v.finding}</p>
                </>}
                <details>
                  <summary>Как считали <ChevronDown size={14} /></summary>
                  {v.type === "связь" && <p>Совпадение не доказывает причину.</p>}
                  {v.evidence.map((line) => <p key={line}>{line}</p>)}
                </details>
              </div>
            </article>
          ))}
          {cards.length > 1 && (
            <button className="aiMore" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              {expanded ? "Свернуть" : "Все выводы · " + cards.length}
              <ChevronDown size={16} />
            </button>
          )}
        </>
      ) : (
        state?.enough &&
        !message &&
        !busy && (
          <p className="aiMuted">
            Узнай, как менялись нагрузка, регулярность и результаты в
            упражнениях.
          </p>
        )
      )}
      {delayed && <div className="shimmer aiLoading" aria-hidden="true" />}
      {message && (warning ? (
        <div className="aiWarning" role="alert">
          <CircleAlert size={20} aria-hidden="true" />
          <div>
            <h3>{state?.limited && !failed ? "Лимит запросов" :
              result ? "Анализ не обновлён" : "Анализ не готов"}</h3>
            <p>{message}</p>
          </div>
        </div>
      ) : <small role="status">{message}</small>)}
      {failed ? (
        <button className="secondary" onClick={() => load()}>
          Проверить ещё раз
        </button>
      ) : (
        state &&
        (!result || state.stale) &&
        state.enough &&
        state.configured &&
        (!state.limited || state.external) && (
          <>
            <button
              className="primary"
              disabled={busy}
              onClick={() => load(true)}
            >
              {busy
                ? "Анализируем…"
                : result
                  ? "Обновить анализ"
                  : "Проанализировать прогресс"}
            </button>
          </>
        )
      )}
    </section>
  );
}

export function Progress({
  demo,
  request,
  items,
  start,
}: {
  items: Saved[];
  request: RequestAnalysis;
  demo: boolean;
  start: () => void;
}) {
  const data = useMemo(() => buildHistory(items), [items]);
  const [period, choosePeriod] = useState<Period>("Месяц");
  const [prepared, prepare] = useState<{value?: AnalysisState; pending: Promise<AnalysisState>}>();
  const selection = useRef(0);
  async function switchPeriod(next: Period) {
    const id = ++selection.current;
    if (period === next) return;
    // Commit the chart and its local report together. Never block statistics
    // on a slow server or on generation.
    const pending = request("analysis?period=" + encodeURIComponent(next));
    const snapshot = await Promise.race([
      pending.catch(() => undefined),
      new Promise<undefined>(resolve => window.setTimeout(resolve, 180)),
    ]);
    if (selection.current !== id) return;
    prepare({value:snapshot,pending});
    choosePeriod(next);
  }
  const [metric, select] = useState<Metric>("volume");
  const [group, filter] = useState("Всё тело");
  const [exercise, pick] = useState("");
  const now = today();
  const range = useMemo(
    () => windowFor(period, now, data.workouts[0]?.day ?? now),
    [period, now, data],
  );
  const all = metric === "duration";
  const currentGroup = all ? "Всё тело" : group;
  const result = useMemo(
    () => summary(data, range, metric, currentGroup),
    [data, range, metric, currentGroup],
  );
  const distribution = useMemo(() => breakdown(data, range), [data, range]);
  const awards = useMemo(
    () =>
      data.workouts
        .filter((w) => w.day >= range.start && w.day <= range.end)
        .reverse()
        .flatMap((w) => w.entries.flatMap((s) => s.records)),
    [data, range],
  );
  const choices = [...data.history.values()].sort((a, b) =>
    b.at(-1)!.day.localeCompare(a.at(-1)!.day),
  );
  const weighted = demo && !exercise
    ? choices.filter((sessions) => sessions.some((s) =>
        s.day >= range.start && s.day <= range.end && s.sets.some((set) => (set.kg ?? 0) > 0)))
    : [];
  const rows = data.history.get(exercise) ??
    weighted.find(([s]) => exerciseKey(s.name) === exerciseKey("Жим лёжа")) ??
    weighted[0] ?? choices[0];
  const unit = {
    volume: "кг",
    sets: "подх.",
    reps: "повт.",
    duration: "с",
    sessions: "трен.",
    records: "рек.",
  }[metric];
  const options = Object.keys(metrics) as Metric[];
  if (!items.length)
    return (
      <section className="card pEmpty">
        <ChartNoAxesCombined size={38} />
        <h2>Пока нет тренировок</h2>
        <p>
          После первой сохранённой тренировки здесь появятся графики и
          результаты упражнений.
        </p>
        <button className="primary" onClick={start}>
          Записать тренировку
        </button>
      </section>
    );
  return (
    <>
      <div className="pPeriods" role="group" aria-label="Период">
        {periods.map((p) => (
          <button
            key={p}
            aria-pressed={p === period}
            onClick={() => switchPeriod(p)}
          >
            {p}
          </button>
        ))}
      </div>
      <AnalysisCard
        key={period}
        initial={prepared}
        request={request}
        items={items}
        period={period}
        range={range}
      />
      <section className="card pCard">
        <div className="pControls">
          <Picker
            label="Показатель"
            options={Object.values(metrics)}
            value={metrics[metric]}
            choose={(v) => select(options.find((k) => metrics[k] === v)!)}
          />
          <Picker
            right
            label="Группа мышц"
            value={currentGroup}
            options={["Всё тело", ...muscles]}
            disabled={all}
            choose={filter}
          />
        </div>
        <div aria-live="polite" className="pSummary">
          <div className="pBig">
            {result.value === null ? (
              "—"
            ) : metric === "duration" ? (
              amount(result.value, unit)
            ) : (
              <>
                {format(result.value)} <span>{unit}</span>
              </>
            )}
          </div>
          <small>{interval(range.start, range.end)}</small>
          {range.prior && result.value !== null && (
            <div className="pCompare">
              <Change change={result.change} unit={unit} />
              {result.change && (
                <small>
                  к периоду {interval(range.prior, shift(range.start, -1))}
                </small>
              )}
            </div>
          )}
        </div>
        {result.value === null ? (
          <div className="pNoChart">
            {result.current.length
              ? all
                ? "Длительность не указана"
                : "Нет подходов с указанным весом"
              : "Нет тренировок по выбранным фильтрам"}
          </div>
        ) : (
          <Chart
            key={metric + currentGroup + period}
            points={bins(result.current, range)}
            unit={unit}
          />
        )}
        {metric === "volume" && (
          <small className="pNote">
            Тоннаж учитывает только указанный вес.
          </small>
        )}
        {all && (
          <small className="pNote">
            Время учитывается целиком за тренировку.
            {result.incomplete ? " Часть записей без длительности." : ""}
          </small>
        )}
      </section>
      {rows && (
        <>
          <h2>По упражнениям</h2>
          <section className="card pCard">
            <Picker
              search
              label="Выбрать упражнение"
              value={rows[0].name}
              options={choices.map((c) => c[0].name)}
              choose={(v) => pick(exerciseKey(v))}
            />
            <ExercisePanel
              key={exerciseKey(rows[0].name)}
              rows={rows}
              range={range}
            />
          </section>
        </>
      )}
      <h2>Личные рекорды</h2>
      <section className="card pCard">
        <small>{interval(range.start, range.end)}</small>
        <Awards key={period} rows={awards} />
        {!!awards.length && (
          <small className="pNote">
            Сравниваем с лучшими результатами до каждой тренировки. Первый
            результат и повторы рекорда не учитываем.
          </small>
        )}
      </section>
      <h2>Нагрузка по группам</h2>
      <section className="card pCard">
        <small>{interval(range.start, range.end)}</small>
        {!distribution.length ? (
          <p>Нет выполненных подходов за период</p>
        ) : (
          <>
            {distribution.map((r) => (
              <div key={r.group} className="pMuscle">
                <div className="pLine">
                  <strong>{r.group}</strong>
                  <b>{format(Math.round(r.share * 10) / 10)}%</b>
                </div>
                <div className="pBar">
                  <i style={{ width: r.share + "%" }} />
                </div>
                <div className="pLine">
                  <small>
                    {r.sets} подх. · {r.count} трен.
                    {r.volume !== null ? " · " + amount(r.volume, "кг") : ""}
                  </small>
                  {r.change && <Change change={r.change} unit="" />}
                </div>
              </div>
            ))}
            <small className="pNote">
              Проценты показывают долю выполненных подходов на каждую группу
              мышц. Каждый подход учитываем один раз.{" "}
              {range.prior &&
                "Изменение считаем в подходах по сравнению с предыдущим периодом."}
            </small>
          </>
        )}
      </section>
    </>
  );
}
