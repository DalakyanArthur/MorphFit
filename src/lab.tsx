import { Skeleton, useDelayedLoading } from "./skeleton";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { record } from "./microphone";
import second from "./phrases.json";
import third from "./phrases3.json";
const round = new URLSearchParams(location.search).get("round") === "2" ? 2 : 3;
const phrases = round === 3 ? third : second;
document.title = "Morph Fit · GigaAM v4 · Тест " + round;
import type { Draft } from "./domain";
import "./lab.css";
const names = { v4: "GigaAM v4" };
type Model = keyof typeof names;
type Result = {
  raw: string;
  text: string;
  ms: number;
  engine: Model;
  grade?: string;
  parsed?: string;
  score?: string;
  naming?: string;
  metrics?: Draft["metrics"];
};
type Entry = { note?: string; models: Partial<Record<Model, Result>> };
const key = "morph-lab-v4-round-" + round;
function rated(x: Entry) {
  const v = x.models.v4;
  return !!(v?.grade && v.score && (round === 2 || v.naming));
}
function initial(): Entry[] {
  try {
    const a = JSON.parse(localStorage.getItem(key) || "null");
    if (a?.length === 20) return a;
  } catch {}
  return phrases.map(() => ({ models: {} }));
}
async function send(path: string, body: ArrayBuffer | { text: string }) {
  const audio = body instanceof ArrayBuffer;
  const r = await fetch("/api/" + path, {
    method: "POST",
    headers: {
      "x-morph": "1",
      "Content-Type": audio ? "application/octet-stream" : "application/json",
    },
    body: audio ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(audio ? 190000 : 78000),
  });
  const o = await r.json();
  if (!r.ok) throw Error(o.error || "Ошибка сервера");
  return o;
}
function download(rows: Entry[]) {
  const header = [
    "№",
    "Фраза",
    "Ориентир",
    ...Object.values(names).flatMap((n) => [
      n,
      n + " мс",
      n + " речь",
      n + " разбор",
      n + " оценка разбора",
    ]),
    ...(round === 3
      ? [
          "Название",
          "Локально упражнений",
          "Фрагментов GigaChat",
          "Запросы",
          "Разбор мс",
        ]
      : []),
    "Заметка",
  ];
  const table = phrases.map((p, i) => [
    i + 1,
    ...p,
    ...(Object.keys(names) as Model[]).flatMap((m) => {
      const r = rows[i].models[m];
      return [r?.raw, r?.ms, r?.grade, r?.parsed, r?.score];
    }),
    ...(round === 3
      ? [
          rows[i].models.v4?.naming,
          rows[i].models.v4?.metrics?.local,
          rows[i].models.v4?.metrics?.remote,
          rows[i].models.v4?.metrics?.requests,
          rows[i].models.v4?.metrics?.elapsedMs,
        ]
      : []),
    rows[i].note,
  ]);
  const csv = [header, ...table]
    .map((row) =>
      row
        .map(
          (x) =>
            '"' +
            String(x ?? "")
              .replace(/^(\s*[=+@-])/, "'$1")
              .replaceAll('"', '""') +
            '"',
        )
        .join(";"),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = "MorphFit-v4-round-" + round + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function Lab() {
  const [rows, setRows] = useState(initial);
  const [idx, jump] = useState(() =>
    Math.max(
      0,
      rows.findIndex((x) => !rated(x)),
    ),
  );
  const [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [storage, warning] = useState(false);
  const mic = useRef<Awaited<ReturnType<typeof record>> | null>(null);
  const [seconds, tick] = useState(0);
  const row = rows[idx];
  const delayed = useDelayedLoading(
    busy === "voice" || busy === "parse" ? busy : "",
  );
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(rows));
    } catch {
      warning(true);
    }
  }, [rows]);
  useEffect(() => {
    if (busy !== "rec") return;
    const start = Date.now();
    const t = setInterval(() => {
      const n = Math.floor((Date.now() - start) / 1000);
      tick(n);
      if (n >= 120) void finish();
    }, 250);
    return () => clearInterval(t);
  }, [busy]);
  function update(x: Entry) {
    setRows((old) => old.map((r, i) => (i === idx ? x : r)));
  }
  function patch(m: Model, fields: Partial<Result>) {
    update({
      ...row,
      models: { ...row.models, [m]: { ...row.models[m]!, ...fields } },
    });
  }
  async function start() {
    fail("");
    wait("mic");
    try {
      mic.current = await record();
      tick(0);
      wait("rec");
    } catch {
      fail("Разреши доступ к микрофону и попробуй снова.");
      wait("");
    }
  }
  async function finish() {
    if (!mic.current) return;
    const audio = mic.current.stop();
    mic.current = null;
    wait("voice");
    try {
      const result = await send("voice", audio);
      update({ models: { v4: result } });
    } catch (e) {
      fail((e as Error).message);
    }
    wait("");
  }
  async function parse() {
    fail("");
    wait("parse");
    try {
      const d: Draft = await send("parse", { text: row.models.v4!.text });
      patch("v4", {
        parsed: [
          d.mode,
          d.metrics &&
            `Локально упражнений — ${d.metrics.local}, разобрано фрагментов через GigaChat — ${d.metrics.remote}, запросов — ${d.metrics.requests}, разбор — ${d.metrics.elapsedMs} мс`,
          d.title,
          ...d.exercises
            .filter((x) => x.name)
            .map(
              (e) =>
                e.name +
                " · " +
                e.sets
                  .map(
                    (s) =>
                      (s.kg === null ? "—" : s.kg + " кг") +
                      " × " +
                      (s.reps ?? "—"),
                  )
                  .join(", ") +
                " " +
                e.note,
            ),
          d.message,
        ]
          .filter(Boolean)
          .join("\n"),
        score: "",
        naming: "",
        metrics: d.metrics,
      });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait("");
    }
  }
  function go(n: number) {
    jump(n);
    fail("");
    window.scrollTo(0, 0);
  }
  function grade(m: Model, field: "grade" | "score" | "naming") {
    return (
      <div className="grade">
        {["Верно", "Ошибка"].map((x) => (
          <button
            key={x}
            aria-pressed={row.models[m]?.[field] === x}
            disabled={!!busy}
            onClick={() => patch(m, { [field]: x })}
          >
            {x}
          </button>
        ))}
      </div>
    );
  }
  return (
    <>
      <header>
        <strong>
          MORPH FIT <span>/ Тест {round}</span>
        </strong>
        <button onClick={() => download(rows)}>Скачать CSV</button>
      </header>
      <small>Оценено · {rows.filter(rated).length} из 20</small>
      <div className="steps">
        {phrases.map((_, i) => (
          <button
            disabled={!!busy}
            key={i}
            className={rated(rows[i]) ? "rated" : ""}
            aria-current={i === idx ? "step" : undefined}
            onClick={() => go(i)}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <section>
        <small>Произнеси фразу {idx + 1} в привычном темпе</small>
        <h2>{phrases[idx][0]}</h2>

        {delayed === "voice" ? (
          <Skeleton view="check" />
        ) : busy === "rec" ? (
          <button className="stop" onClick={finish}>
            ■ Остановить · {seconds} с
          </button>
        ) : (
          <button className="main" disabled={!!busy} onClick={start}>
            {row.models.v4 ? "Перезаписать фразу" : "Записать фразу"}
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        <small>
          Распознавание на компьютере. Звук остаётся в памяти до обработки.
          Время включает запуск движка. Повторная запись заменит результаты этой
          фразы.
        </small>
      </section>
      {delayed === "voice" ? (
        <section>
          <Skeleton view="inline" />
        </section>
      ) : (
        (Object.keys(names) as Model[]).map((m) => {
          const r = row.models[m];
          return (
            r && (
              <section key={m}>
                <header>
                  <b>{names[m]}</b>
                  <small>{(r.ms / 1000).toFixed(2)} с</small>
                </header>
                <p>{r.raw}</p>
                <small>Точность расшифровки</small>
                {grade(m, "grade")}
              </section>
            )
          );
        })
      )}
      {delayed !== "voice" && row.models.v4 && (
        <section>
          <b>Ориентир</b>
          <p>{phrases[idx][1]}</p>
          {delayed === "parse" ? (
            <Skeleton view="inline" />
          ) : (
            <>
              <button className="main" disabled={!!busy} onClick={parse}>
                Структурировать запись
              </button>
              <small>
                Неясные фрагменты могут отправляться в GigaChat. Дневник не
                изменится.
              </small>
              {row.models.v4.parsed && (
                <>
                  <p>{row.models.v4.parsed}</p>
                  {round === 3 && (
                    <>
                      <small>Название, инвентарь и хват</small>
                      {grade("v4", "naming")}
                      <small>Подходы, вес, повторы и комментарии</small>
                    </>
                  )}
                  {grade("v4", "score")}
                </>
              )}
            </>
          )}
        </section>
      )}
      <textarea
        disabled={!!busy}
        placeholder="Заметка об ошибке"
        aria-label="Заметка"
        value={row.note || ""}
        onChange={(e) => update({ ...row, note: e.target.value })}
      />
      <footer>
        <button disabled={!idx || !!busy} onClick={() => go(idx - 1)}>
          Назад
        </button>
        {idx === phrases.length - 1 ? (
          <button onClick={() => download(rows)}>Скачать CSV</button>
        ) : (
          <button disabled={!!busy} onClick={() => go(idx + 1)}>
            Дальше →
          </button>
        )}
      </footer>
      <small>
        {storage
          ? "Хранилище недоступно. Скачай CSV перед закрытием."
          : "Тексты и оценки сохраняются в этом браузере. В конце скачай CSV. Оценивай смысл и числа, различия в пунктуации можно пропустить."}
      </small>
    </>
  );
}
createRoot(document.getElementById("lab")!).render(<Lab />);
