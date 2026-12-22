import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from 'lucide-react';

/**
 * Calendar date / month picker used by every `<Input type="date|month">` in the app.
 * - Click (or focus) opens a calendar; Today / Yesterday one-tap buttons.
 * - Type it instead: 16, 16/12, 16/12/26, 16-12-2026, "t" = today, "y" = yesterday, "+2" / "-1" days.
 * - ↑ / ↓ = next / previous day, PgUp / PgDn = month, Enter = done, Esc = close.
 * onChange is called like a native input: onChange({ target: { value: 'YYYY-MM-DD' } }).
 */

const ISO = 'YYYY-MM-DD';
const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseTyped(text, base, mode) {
  const s = String(text || '').trim().toLowerCase();
  if (!s) return null;
  const ref = base && base.isValid() ? base : dayjs();
  if (mode === 'month') {
    let m = s.match(/^(\d{1,2})[\s/.-]+(\d{2,4})$/);
    if (m) return dayjs(new Date(normYear(m[2]), Number(m[1]) - 1, 1));
    m = s.match(/^([a-z]{3,})[\s/.-]*(\d{2,4})?$/);
    if (m) {
      const idx = MONTHS.findIndex((x) => m[1].startsWith(x.toLowerCase()));
      if (idx >= 0) return dayjs(new Date(m[2] ? normYear(m[2]) : ref.year(), idx, 1));
    }
    m = s.match(/^(\d{4})-(\d{1,2})$/);
    if (m) return dayjs(new Date(Number(m[1]), Number(m[2]) - 1, 1));
    return null;
  }
  if (s === 't' || s === 'today') return dayjs().startOf('day');
  if (s === 'y' || s === 'yesterday') return dayjs().subtract(1, 'day').startOf('day');
  let m = s.match(/^([+-])(\d{1,3})$/);
  if (m) return ref.add(m[1] === '+' ? Number(m[2]) : -Number(m[2]), 'day');
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})(?:[\s/.-]+(\d{1,2}|[a-z]{3,}))?(?:[\s/.-]+(\d{2,4}))?$/);
  if (m) {
    let mon = ref.month() + 1;
    if (m[2]) {
      if (/^\d+$/.test(m[2])) mon = Number(m[2]);
      else {
        const idx = MONTHS.findIndex((x) => m[2].startsWith(x.toLowerCase()));
        if (idx < 0) return null;
        mon = idx + 1;
      }
    }
    return valid(m[3] ? normYear(m[3]) : ref.year(), mon, Number(m[1]));
  }
  // 6/8 digits without separators: 161226 / 16122026
  m = s.match(/^(\d{2})(\d{2})(\d{2}|\d{4})$/);
  if (m) return valid(normYear(m[3]), Number(m[2]), Number(m[1]));
  return null;
}
const normYear = (y) => (String(y).length <= 2 ? 2000 + Number(y) : Number(y));
function valid(y, m, d) {
  const x = dayjs(new Date(y, m - 1, d));
  return x.isValid() && x.date() === d && x.month() === m - 1 ? x : null;
}

function usePopoverPosition(open, anchorRef, popRef) {
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect();
      if (!a) return;
      const h = popRef.current?.offsetHeight || 360;
      const w = popRef.current?.offsetWidth || 300;
      const below = window.innerHeight - a.bottom;
      const top = below < h + 12 && a.top > h + 12 ? a.top - h - 6 : a.bottom + 6;
      const left = Math.max(8, Math.min(a.left, window.innerWidth - w - 8));
      setPos({ top, left });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, anchorRef, popRef]);
  return pos;
}

export function DatePicker({ value, onChange, min, max, mode = 'date', className, disabled, readOnly, required, placeholder, id, name, autoFocus, invalid, title }) {
  const isMonth = mode === 'month';
  const fmt = isMonth ? 'MMM YYYY' : 'DD MMM YYYY';
  const cur = value ? dayjs(isMonth ? `${value}-01` : String(value).slice(0, 10)) : null;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState(() => (cur && cur.isValid() ? cur : dayjs()).startOf('month'));
  const [pickMonth, setPickMonth] = useState(isMonth);
  const anchor = useRef(null);
  const pop = useRef(null);
  const input = useRef(null);
  const pos = usePopoverPosition(open, anchor, pop);
  const minD = min ? dayjs(isMonth ? `${min}-01` : min) : null;
  const maxD = max ? dayjs(isMonth ? `${max}-01` : max) : null;
  const locked = disabled || readOnly;

  useEffect(() => { if (open) { setView((cur && cur.isValid() ? cur : dayjs()).startOf(isMonth ? 'year' : 'month')); setPickMonth(isMonth); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!anchor.current?.contains(e.target) && !pop.current?.contains(e.target)) { setOpen(false); commitText(); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const outOfRange = (d, unit = 'day') => (minD && d.isBefore(minD, unit)) || (maxD && d.isAfter(maxD, unit));
  const emit = (d) => {
    if (!d) return;
    if (outOfRange(d, isMonth ? 'month' : 'day')) return;
    onChange?.({ target: { value: d.format(isMonth ? 'YYYY-MM' : ISO), name } });
  };
  const choose = (d) => { emit(d); setEditing(false); setOpen(false); input.current?.blur(); };

  function commitText() {
    if (!editing) return;
    setEditing(false);
    if (!text.trim()) { if (!required && value) onChange?.({ target: { value: '', name } }); return; }
    const d = parseTyped(text, cur, mode);
    if (d) emit(d);
  }

  const onKey = (e) => {
    if (locked) return;
    const base = cur && cur.isValid() ? cur : dayjs();
    const unit = isMonth ? 'month' : 'day';
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = base.add(e.key === 'ArrowUp' ? 1 : -1, unit);
      setEditing(false); emit(d); setView(d.startOf('month'));
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      const d = base.add(e.key === 'PageUp' ? 1 : -1, isMonth ? 'year' : 'month');
      setEditing(false); emit(d); setView(d.startOf('month'));
    } else if (e.key === 'Enter') {
      e.preventDefault(); commitText(); setOpen(false);
    } else if (e.key === 'Escape') {
      if (open) { e.stopPropagation(); setOpen(false); setEditing(false); }
    } else if (e.key === 'Tab') {
      commitText(); setOpen(false);
    }
  };

  const shown = editing ? text : cur && cur.isValid() ? cur.format(fmt) : '';
  const weekday = !isMonth && cur && cur.isValid() && !editing ? cur.format('ddd') : null;
  const preview = editing && text.trim() ? parseTyped(text, cur, mode) : null;

  // ── day grid ──
  const days = useMemo(() => {
    const start = view.startOf('month');
    const offset = (start.day() + 6) % 7; // Monday first
    const first = start.subtract(offset, 'day');
    return Array.from({ length: 42 }, (_, i) => first.add(i, 'day'));
  }, [view]);
  const today = dayjs();

  return (
    <div ref={anchor} className={clsx('relative', className?.includes('w-') ? null : 'w-full')} style={{ width: undefined }}>
      <div className={clsx('input flex items-center gap-2 pr-1', invalid && 'input-invalid', locked && 'input-readonly', className)} onClick={() => { if (!locked) { setOpen(true); input.current?.focus(); } }}>
        <CalendarDays className={clsx('size-4 shrink-0', open ? 'text-brand-600' : 'text-slate-400')} />
        <input
          ref={input} id={id} name={name} autoFocus={autoFocus} title={title || (isMonth ? 'Type 12/2026 or Dec 26 · ↑↓ change month' : 'Type 16/12, 16-12-26, t = today, y = yesterday · ↑↓ change day')}
          disabled={disabled} readOnly={readOnly} required={required}
          placeholder={placeholder || (isMonth ? 'Choose month' : 'Choose date')}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-400"
          value={shown}
          onFocus={(e) => { if (!locked) { setOpen(true); setText(cur && cur.isValid() ? cur.format(isMonth ? 'MM/YYYY' : 'DD/MM/YYYY') : ''); setEditing(true); requestAnimationFrame(() => e.target.select()); } }}
          onChange={(e) => { setEditing(true); setText(e.target.value); const d = parseTyped(e.target.value, cur, mode); if (d) setView(d.startOf('month')); }}
          onBlur={() => { if (!pop.current?.matches(':hover')) { commitText(); } }}
          onKeyDown={onKey}
        />
        {weekday && <span className="shrink-0 text-[11px] font-medium text-slate-400">{weekday}</span>}
        {preview && <span className="shrink-0 rounded bg-brand-50 px-1.5 text-[11px] font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300">{preview.format(isMonth ? 'MMM YYYY' : 'DD MMM YY')}</span>}
        {!required && value && !locked && (
          <button type="button" tabIndex={-1} title="Clear" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/10"
            onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); setEditing(false); onChange?.({ target: { value: '', name } }); }}>
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {open && !locked && createPortal(
        <div ref={pop} onMouseDown={(e) => e.preventDefault()}
          className="fixed z-[1000] w-[292px] select-none rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl ring-1 ring-black/5 dark:border-white/10 dark:bg-slate-900"
          style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}>
          {/* header */}
          <div className="mb-2 flex items-center gap-1">
            <NavBtn onClick={() => setView(view.subtract(1, 'year'))} title="Previous year"><ChevronsLeft className="size-4" /></NavBtn>
            {!pickMonth && <NavBtn onClick={() => setView(view.subtract(1, 'month'))} title="Previous month"><ChevronLeft className="size-4" /></NavBtn>}
            <button type="button" onClick={() => setPickMonth(!pickMonth || isMonth)} className="flex-1 rounded-lg py-1 text-center text-sm font-bold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-white/10">
              {pickMonth ? view.format('YYYY') : view.format('MMMM YYYY')}
            </button>
            {!pickMonth && <NavBtn onClick={() => setView(view.add(1, 'month'))} title="Next month"><ChevronRight className="size-4" /></NavBtn>}
            <NavBtn onClick={() => setView(view.add(1, 'year'))} title="Next year"><ChevronsRight className="size-4" /></NavBtn>
          </div>

          {pickMonth ? (
            <div className="grid grid-cols-3 gap-1.5">
              {MONTHS.map((m, i) => {
                const d = view.month(i).startOf('month');
                const sel = cur && cur.isValid() && cur.isSame(d, 'month');
                const dis = (minD && d.isBefore(minD, 'month')) || (maxD && d.isAfter(maxD, 'month'));
                const now = today.isSame(d, 'month');
                return (
                  <button key={m} type="button" disabled={dis}
                    onClick={() => (isMonth ? choose(d) : (setView(d), setPickMonth(false)))}
                    className={clsx('rounded-xl py-2.5 text-sm font-semibold transition',
                      sel ? 'bg-brand-700 text-white shadow' : now ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-300 dark:bg-brand-950 dark:text-brand-200' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10',
                      dis && 'cursor-not-allowed opacity-30')}>
                    {m}
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 text-center text-[10.5px] font-semibold uppercase text-slate-400">
                {WEEK.map((w) => <div key={w} className={clsx('py-1', w === 'Su' && 'text-rose-400')}>{w}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-0.5">
                {days.map((d) => {
                  const inMonth = d.month() === view.month();
                  const sel = cur && cur.isValid() && cur.isSame(d, 'day');
                  const isToday = d.isSame(today, 'day');
                  const dis = outOfRange(d);
                  return (
                    <button key={d.format(ISO)} type="button" disabled={dis} onClick={() => choose(d)}
                      className={clsx('h-9 rounded-xl text-sm tabular-nums transition',
                        sel ? 'bg-brand-700 font-bold text-white shadow' : isToday ? 'font-bold text-brand-700 ring-1 ring-brand-400 dark:text-brand-300' : inMonth ? 'text-slate-800 hover:bg-brand-50 dark:text-slate-100 dark:hover:bg-white/10' : 'text-slate-300 hover:bg-slate-50 dark:text-slate-600',
                        !sel && d.day() === 0 && inMonth && 'text-rose-500',
                        dis && 'cursor-not-allowed opacity-25 hover:bg-transparent')}>
                      {d.date()}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="mt-2 flex items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-white/10">
            {isMonth ? (
              <>
                <Quick onClick={() => choose(dayjs().startOf('month'))} disabled={outOfRange(dayjs(), 'month')}>This month</Quick>
                <Quick onClick={() => choose(dayjs().subtract(1, 'month').startOf('month'))}>Last month</Quick>
              </>
            ) : (
              <>
                <Quick onClick={() => choose(dayjs().startOf('day'))} disabled={outOfRange(dayjs())}>Today</Quick>
                <Quick onClick={() => choose(dayjs().subtract(1, 'day').startOf('day'))} disabled={outOfRange(dayjs().subtract(1, 'day'))}>Yesterday</Quick>
                {cur && cur.isValid() && <Quick onClick={() => choose(cur.subtract(1, 'day'))} title="Day before the chosen date">−1 day</Quick>}
              </>
            )}
            <span className="ml-auto text-[10px] text-slate-400">{isMonth ? 'type 12/26' : 'type 16/12 · t · y'}</span>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

const NavBtn = ({ children, ...p }) => <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-slate-100" {...p}>{children}</button>;
const Quick = ({ children, disabled, ...p }) => (
  <button type="button" disabled={disabled} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-brand-100 hover:text-brand-800 disabled:opacity-30 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-brand-900" {...p}>{children}</button>
);
