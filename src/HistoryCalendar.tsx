import React, { useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Saved } from "./domain";
import { calendarMonth, monthAt } from "./calendar";
import "./calendar.css";

export type HistoryFilter = { month: string; day?: string };

export function HistoryCalendar({
  items,
  filter,
  onChange,
  today,
}: {
  items: Saved[];
  filter: HistoryFilter;
  onChange: (filter: HistoryFilter) => void;
  today: string;
}) {
  const { month, day: selected } = filter;
  const current = today.slice(0, 7);
  const { title, caption, days, offset } = calendarMonth(month, items);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const direction = useRef(0);
  function swipe(x: number, y: number, scale = 1) {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (Math.abs(dx) > 48 * scale && Math.abs(dx) > 1.5 * Math.abs(dy))
      move(monthAt(month, dx < 0 ? 1 : -1));
  }
  function move(next: string) {
    if (next > current || next < "0001-01" || next === month) return;
    direction.current = next > month ? 1 : -1;
    onChange({ month: next });
  }
  return (
    <section
      className="calendar"
      aria-label="Календарь тренировок"
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button === 0)
          touch.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== "mouse") return;
        const el = e.currentTarget;
        if (el.hasPointerCapture(e.pointerId))
          swipe(
            e.clientX,
            e.clientY,
            el.getBoundingClientRect().width / el.offsetWidth,
          );
        else touch.current = null;
      }}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touch.current =
          e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchCancel={() => {
        touch.current = null;
      }}
      onTouchEnd={(e) => {
        swipe(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
      }}
    >
      <div className="calHead">
        <div aria-live="polite" aria-atomic="true">
          <h2>{title}</h2>
          <small>{caption}</small>
        </div>
        {month !== current && (
          <button className="calToday" onClick={() => move(current)}>
            Сегодня
          </button>
        )}
        <div className="calArrows">
          <button
            aria-label="Предыдущий месяц"
            disabled={month === "0001-01"}
            onClick={() => move(monthAt(month, -1))}
          >
            <ChevronLeft size={19} />
          </button>
          <button
            aria-label="Следующий месяц"
            disabled={month === current}
            onClick={() => move(monthAt(month, 1))}
          >
            <ChevronRight size={19} />
          </button>
        </div>
      </div>
      <div className="calWeek" aria-hidden="true">
        {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div key={month} className="calDays" data-direction={direction.current}>
        {days.map(({ day, count }, i) => (
          <button
            key={day}
            style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
            aria-current={day === today ? "date" : undefined}
            aria-pressed={day === selected}
            aria-label={
              new Date(day + "T12:00:00").toLocaleDateString("ru-RU", {
                day: "numeric",
                month: "long",
                year: "numeric",
              }) + (count ? ", тренировок " + count : ", нет тренировок")
            }
            disabled={day > today}
            className={count ? "trained" : undefined}
            onClick={() =>
              onChange({ month, day: day === selected ? undefined : day })
            }
          >
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
