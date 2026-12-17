import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Flame, Plus } from 'lucide-react';
import { get } from '../../services/api';
import { num } from '../../utils/format';

/** Company heat format <day><month letter><YY>-<NN>. The prefix comes from the date; only the -NN is typed. */
const LETTERS = 'ABCDEFGHIJKL';
export function heatPrefix(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
  return `${d}${LETTERS[m - 1]}${String(y).slice(2)}`;
}
export const heatNo = (isoDate, seq) => (seq ? `${heatPrefix(isoDate)}-${String(seq).padStart(2, '0')}` : '');

export function HeatInput({ date, value, onChange, invalid, autoFocus }) {
  const day = useQuery({ queryKey: ['production', 'heats-day', date], queryFn: () => get('/production/heats/day', { date }), enabled: !!date, staleTime: 15_000 });
  const d = day.data;
  const seq = String(value || '');
  const padded = seq ? seq.padStart(2, '0') : '';
  const existing = d?.heats?.find((h) => h.seq === padded);
  return (
    <div>
      <div className={clsx('input flex items-center gap-0 p-0 pl-2.5', invalid && 'input-invalid')}>
        <Flame className="mr-1.5 size-4 shrink-0 text-orange-500" />
        <span className="tabular select-none font-semibold text-slate-500" title="From the date — not typed">{heatPrefix(date)}-</span>
        <input
          autoFocus={autoFocus} inputMode="numeric" maxLength={3} placeholder="01"
          className="tabular h-full w-12 min-w-0 flex-1 bg-transparent px-0.5 font-bold text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-300 dark:text-white"
          value={seq}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 3))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const n = Math.max(1, (Number(seq) || 0) + (e.key === 'ArrowUp' ? 1 : -1));
              onChange(String(n).padStart(2, '0'));
            }
          }}
        />
        {seq && <span className={clsx('mr-2 shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold', existing ? 'bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300')}>
          {existing ? 'existing heat' : 'new heat'}
        </span>}
      </div>
      {d && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {d.heats.slice(-8).map((h) => (
            <button key={h.id} type="button" title={`${h.heatNo}: ${h.items || 'no items yet'} · ${num(h.castings, 0)} castings`}
              onClick={() => onChange(h.seq)}
              className={clsx('rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular transition', padded === h.seq ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-brand-100 dark:bg-white/10 dark:text-slate-300')}>
              -{h.seq}
            </button>
          ))}
          <button type="button" onClick={() => onChange(d.next)} title="Next new heat of this day"
            className={clsx('inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold transition', padded === d.next ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300')}>
            <Plus className="size-3" />new -{d.next}
          </button>
        </div>
      )}
    </div>
  );
}

/** How the castings will count against open POs — oldest PO first (same order the server uses). */
export function fifoSplit(openLines, castings) {
  let left = Number(castings) || 0;
  const out = [];
  for (const l of openLines || []) {
    if (left <= 0) break;
    const take = Math.min(left, Number(l.pendingProductionQty) || 0);
    if (take > 0) { out.push({ poNumber: l.poNumber, qty: take, pending: Number(l.pendingProductionQty) }); left -= take; }
  }
  return { parts: out, stock: left > 0 ? left : 0 };
}
