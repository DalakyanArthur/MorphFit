import React, { useEffect, useState } from "react";
// Delay the visual placeholder only. Never delay the request or the result.
export function useDelayedLoading<T extends string>(operation: T) {
  const [visible, setVisible] = useState<T | "">("");
  useEffect(() => {
    setVisible("");
    if (!operation) return;
    const timer = window.setTimeout(() => setVisible(operation), 1200);
    return () => window.clearTimeout(timer);
  }, [operation]);
  return operation === visible ? visible : "";
}
import "./skeleton.css";
type View =
  | "home"
  | "history"
  | "progress"
  | "settings"
  | "voice"
  | "parse"
  | "save"
  | "delete"
  | "check"
  | "inline"
  | "dialog";
function Bar({
  w = "100%",
  h = 14,
  round = false,
}: {
  w?: string;
  h?: number;
  round?: boolean;
}) {
  return (
    <span
      className="shimmer"
      style={{
        width: w,
        height: h,
        borderRadius: round
          ? "50%"
          : h >= 40 && h <= 56
            ? "var(--radius-pill)"
            : "var(--radius-field)",
      }}
    />
  );
}
function Lines() {
  return (
    <>
      <Bar w="74%" h={19} />
      <Bar w="95%" />
      <Bar w="56%" />
    </>
  );
}
function Table() {
  return (
    <div className="sk-card">
      <Bar w="63%" h={20} />
      <Bar w="41%" h={12} />
      <div className="sk-rule" />
      {[1, 2, 3].map((i) => (
        <div key={i} className="sk-row">
          <Bar w="16%" h={40} />
          <Bar w="31%" h={40} />
          <Bar w="31%" h={40} />
          <Bar w="32px" h={32} round />
        </div>
      ))}
      <Bar w="47%" />
      <Bar h={42} />
    </div>
  );
}
function Stats() {
  return (
    <div className="sk-row">
      {[1, 2, 3].map((i) => (
        <div key={i} className="sk-stat">
          <Bar w="64%" h={20} />
          <Bar w="84%" h={11} />
        </div>
      ))}
    </div>
  );
}
export function Skeleton({ view }: { view: View }) {
  const list = view === "history" || view === "settings" || view === "delete";
  const full = ["voice", "parse", "save", "delete"].includes(view);
  return (
    <div
      className={"sk sk-" + view}
      role="status"
      aria-label="Загрузка"
      data-loading={view}
    >
      {full && (
        <div className="sk-row">
          <Bar w="44px" h={44} round />
          <Bar w="45%" h={19} />
          <Bar w="44px" h={44} round />
        </div>
      )}

      {view === "voice" && (
        <>
          <div className="sk-card sk-paper">
            <Bar w="33%" h={12} />
            <Lines />
          </div>
          <Bar w="45%" h={18} />
          <div className="sk-row">
            <Bar w="32%" h={54} />
            <Bar w="32%" h={54} />
            <Bar w="32%" h={54} />
          </div>
          <Bar w="88%" />
        </>
      )}
      {view === "parse" && (
        <>
          <Stats />
          <Bar w="43%" />
          <Table />
          <Table />
        </>
      )}
      {view === "home" && (
        <>
          <div className="sk-card">
            <Lines />
          </div>
          <Stats />
        </>
      )}
      {view === "save" && (
        <>
          <div className="sk-card">
            <Bar w="40%" />
            <Bar w="70%" h={25} />
            <Bar h={72} />
            <div className="sk-row">
              <Bar w="48%" h={72} />
              <Bar w="48%" h={72} />
            </div>
          </div>
          <Bar w="42%" h={20} />
          <div className="sk-card">
            <Lines />
            <div className="sk-rule" />
            <Lines />
          </div>
        </>
      )}
      {view === "progress" && (
        <>
          <Bar h={42} />
          <div className="sk-card">
            <Bar w="65%" />
            <Bar w="44%" h={34} />
            <Bar h={150} />
          </div>
          <Lines />
        </>
      )}
      {list &&
        [1, 2, 3].map((i) => (
          <div key={i} className="sk-card">
            <Lines />
            {view === "settings" && <Bar h={46} />}
          </div>
        ))}
      {view === "dialog" && <Table />}
      {view === "inline" && <Lines />}
      {view === "check" && <Bar h={54} />}
      {(view === "save" || view === "voice") && (
        <div className="sk-foot">
          {view === "voice" && <Bar h={56} />}
          <Bar h={56} />
        </div>
      )}
    </div>
  );
}
