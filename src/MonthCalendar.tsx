import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { addDays, addMonths, dateForDisplay, firstOfMonth, formatDay, mondayOf } from '../shared/dates';

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const fullDate = new Intl.DateTimeFormat('en-CA', { dateStyle: 'full', timeZone: 'UTC' });
const keyOffset: Readonly<Partial<Record<string, number>>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function MonthCalendar({ month, week, today, onMonthChange, onSelectDate }: {
  month: string;
  week: string;
  today: string;
  onMonthChange: (month: string) => void;
  onSelectDate: (date: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [focused, setFocused] = useState<{ month: string; day: string } | null>(null);
  const grid = useRef<HTMLTableElement>(null);
  const nextFocus = useRef<string | null>(null);
  const start = mondayOf(month);
  const nextMonth = addMonths(month, 1);
  const monthLabel = formatDay(month, { month: 'long', year: 'numeric' });
  const anchor = today >= week && today <= addDays(week, 6) ? today : week;
  const defaultTabDate = anchor >= month && anchor < nextMonth ? anchor : month;
  const tabDate = focused?.month === month ? focused.day : defaultTabDate;

  function focusDate(day: string): boolean {
    const button = grid.current?.querySelector<HTMLButtonElement>(`[data-calendar-date="${day}"]`);
    button?.focus();
    return Boolean(button);
  }

  useLayoutEffect(() => {
    if (nextFocus.current) {
      focusDate(nextFocus.current);
      nextFocus.current = null;
    }
  }, [month]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const offset = keyOffset[event.key];
    if (!offset) return;
    event.preventDefault();
    const target = addDays(day, offset);
    if (!focusDate(target)) {
      nextFocus.current = target;
      onMonthChange(firstOfMonth(target));
    }
  }

  return (
    <section className="sidebar-calendar" aria-label="Monthly calendar">
      <button type="button" className="button secondary calendar-toggle" aria-controls="sidebar-month"
        aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}>
        <CalendarDays size={16} /> Calendar <ChevronDown size={16} />
      </button>
      <div className={'calendar-panel' + (expanded ? ' is-expanded' : '')} id="sidebar-month">
        <div className="calendar-heading">
          <button type="button" className="icon-button" aria-label="Previous month" title="Previous month"
            onClick={() => onMonthChange(addMonths(month, -1))}><ChevronLeft size={16} /></button>
          <h2 id="calendar-month" aria-live="polite">{monthLabel}</h2>
          <button type="button" className="icon-button" aria-label="Next month" title="Next month"
            onClick={() => onMonthChange(nextMonth)}><ChevronRight size={16} /></button>
        </div>
        <table className="calendar-grid" aria-labelledby="calendar-month" ref={grid}>
          <thead><tr>{weekdays.map((name) => (
            <th scope="col" key={name}>
              <span className="sr-only">{name}</span><span aria-hidden="true">{name.slice(0, 2)}</span>
            </th>
          ))}</tr></thead>
          <tbody>{Array.from({ length: 6 }, (_, row) => {
            const rowStart = addDays(start, row * 7);
            const shown = rowStart === week;
            return (
              <tr className={shown ? 'calendar-active-week' : undefined} key={rowStart}>
                {Array.from({ length: 7 }, (_, index) => {
                  const day = addDays(rowStart, index);
                  const date = dateForDisplay(day);
                  return (
                    <td key={day}>
                      <button type="button" className="calendar-date" data-calendar-date={day}
                        data-outside-month={day < month || day >= nextMonth ? '' : undefined}
                        aria-label={fullDate.format(date)} aria-pressed={shown}
                        aria-current={day === today ? 'date' : undefined} tabIndex={day === tabDate ? 0 : -1}
                        onFocus={() => setFocused({ month, day })} onKeyDown={(event) => moveFocus(event, day)}
                        onClick={() => onSelectDate(day)}>{date.getUTCDate()}</button>
                    </td>
                  );
                })}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </section>
  );
}
