import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown, Flame, Search } from 'lucide-react';
import { get } from '../../services/api';
import { num, date } from '../../utils/format';

/**
 * Heat number dropdown for Quality: lists every heat the selected item was produced in (latest first),
 * with produced / not-yet-inspected quantities. Typing filters the list; a heat not in the list can still be typed
 * (castings returned by a customer may carry an older or unrecorded heat).
 */
export function HeatSelect({ itemId, value, onChange, invalid, placeholder = 'Choose or type heat number' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const box = useRef(null);
  const pop = useRef(null);
  const input = useRef(null);
  const [pos, setPos] = useState(null);
  const heats = useQuery({ queryKey: ['production', 'heats-for-item', itemId], queryFn: () => get('/production/heats/for-item', { itemId }), enabled: !!itemId, staleTime: 30_000 });
  const all = heats.data || [];
  const term = (open ? q : '').trim().toUpperCase();
  const list = term ? all.filter((h) => h.heatNo.toUpperCase().includes(term)) : all;
  const current = all.find((h) => h.heatNo === value);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const h = Math.min(320, pop.current?.offsetHeight || 320);
      const top = window.innerHeight - r.bottom < h + 10 && r.top > h + 10 ? r.top - h - 4 : r.bottom + 4;
      setPos({ top, left: r.left, width: Math.max(r.width, 320) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, list.length]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target) && !pop.current?.contains(e.target)) { setOpen(false); if (q.trim()) onChange(q.trim().toUpperCase(), null); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, q, onChange]);

  const pick = (h) => { onChange(h.heatNo, h); setOpen(false); setQ(''); input.current?.blur(); };

  return (
    <div ref={box}>
      <div className={clsx('input flex items-center gap-2 pr-2', invalid && 'input-invalid')} onClick={() => { setOpen(true); input.current?.focus(); }}>
        <Flame className="size-4 shrink-0 text-orange-500" />
        <input
          ref={input}
          className="tabular min-w-0 flex-1 bg-transparent font-semibold uppercase outline-none placeholder:font-normal placeholder:normal-case placeholder:text-slate-400"
          placeholder={itemId ? placeholder : 'Select the item first'}
          value={open ? q : value || ''}
          onFocus={() => { setOpen(true); setQ(value || ''); setHi(0); }}
          onChange={(e) => { setQ(e.target.value.toUpperCase()); setHi(0); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((i) => Math.min(i + 1, list.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i) => Math.max(i - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); if (list[hi]) pick(list[hi]); else if (q.trim()) { onChange(q.trim().toUpperCase(), null); setOpen(false); } }
            else if (e.key === 'Escape') { if (open) { e.stopPropagation(); setOpen(false); } }
            else if (e.key === 'Tab') { if (q.trim() && q.trim().toUpperCase() !== value) onChange(q.trim().toUpperCase(), all.find((h) => h.heatNo === q.trim().toUpperCase()) || null); setOpen(false); }
          }}
        />
        {current && !open && <span className={clsx('shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold', current.uninspected > 0 ? 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300' : 'bg-slate-100 text-slate-500 dark:bg-white/10')}>
          {current.uninspected > 0 ? `${num(current.uninspected, 0)} to inspect` : 'inspected'}
        </span>}
        <ChevronDown className={clsx('size-4 shrink-0 text-slate-400 transition', open && 'rotate-180')} />
      </div>
      {open && itemId && createPortal(
        <div ref={pop} onMouseDown={(e) => e.preventDefault()} style={pos ? { top: pos.top, left: pos.left, width: pos.width } : { visibility: 'hidden' }}
          className="fixed z-[1000] max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-2xl dark:border-white/10 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <Search className="size-3" />{heats.isLoading ? 'Loading heats…' : `${list.length} heat${list.length === 1 ? '' : 's'} of this item`}
          </div>
          {list.map((h, i) => (
            <button key={h.id} type="button" onMouseEnter={() => setHi(i)} onClick={() => pick(h)}
              className={clsx('flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm', i === hi ? 'bg-brand-50 dark:bg-white/10' : '', h.heatNo === value && 'ring-1 ring-brand-400')}>
              <span className="tabular w-24 font-bold text-slate-900 dark:text-white">{h.heatNo}</span>
              <span className="flex-1 text-xs text-slate-500">{date(h.producedOn)} · {num(h.produced, 0)} made{h.rejected > 0 ? ` · ${num(h.rejected, 0)} rej.` : ''}</span>
              {h.uninspected > 0
                ? <span className="tabular rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">{num(h.uninspected, 0)} to inspect</span>
                : <span className="text-[11px] text-slate-400">done</span>}
            </button>
          ))}
          {!heats.isLoading && !list.length && (
            <p className="px-3 py-3 text-sm text-slate-500">{q.trim() ? <>No produced heat matches — press <b>Enter</b> to use <b>{q.trim().toUpperCase()}</b>.</> : 'No production recorded for this item yet.'}</p>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
