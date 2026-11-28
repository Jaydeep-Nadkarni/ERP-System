import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Skeleton } from './Feedback';

export function Card({ title, subtitle, actions, children, className, bodyClassName, icon: Icon, noPad }) {
  return (
    <section className={clsx('card flex flex-col', className)}>
      {(title || actions) && (
        <header className="card-header">
          <div className="flex min-w-0 items-center gap-2">
            {Icon && <Icon className="size-4 shrink-0 text-slate-400" />}
            <div className="min-w-0">
              <h3 className="card-title truncate">{title}</h3>
              {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={clsx(!noPad && 'p-4', 'min-h-0 flex-1', bodyClassName)}>{children}</div>
    </section>
  );
}

/**
 * KPI tile. `change` = % vs previous period. `goodWhen` decides colour: 'up' | 'down' | 'neutral'.
 */
export function StatCard({ label, value, unit, change, goodWhen = 'up', sub, icon: Icon, loading, onClick, accent, tone }) {
  const dir = change === null || change === undefined ? 0 : change > 0 ? 1 : change < 0 ? -1 : 0;
  const good = goodWhen === 'neutral' ? null : (goodWhen === 'up' ? dir > 0 : dir < 0);
  const Arrow = dir > 0 ? ArrowUpRight : dir < 0 ? ArrowDownRight : Minus;
  const toneRing = { danger: 'ring-rose-200 dark:ring-rose-900', warning: 'ring-amber-200 dark:ring-amber-900' }[tone] || 'ring-transparent';
  return (
    <div
      onClick={onClick}
      className={clsx('card relative overflow-hidden p-4 ring-1', toneRing, onClick && 'cursor-pointer transition hover:border-brand-300 hover:shadow-md dark:hover:border-brand-700')}
    >
      {accent && <span className="absolute inset-y-0 left-0 w-1 bg-molten-500" />}
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
        {Icon && <span className="rounded-lg bg-slate-100 p-1.5 text-slate-500 dark:bg-slate-800 dark:text-slate-400"><Icon className="size-3.5" /></span>}
      </div>
      {loading ? <Skeleton className="mt-2 h-7 w-28" /> : (
        <p className="tabular mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          {value}{unit && <span className="ml-1 text-sm font-medium text-slate-400">{unit}</span>}
        </p>
      )}
      <div className="mt-1.5 flex min-h-[18px] items-center gap-2 text-xs">
        {change !== undefined && change !== null && !loading && (
          <span className={clsx('inline-flex items-center gap-0.5 rounded px-1 py-px font-semibold', good === null ? 'text-slate-500' : good ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400')}>
            <Arrow className="size-3" />{Math.abs(change).toFixed(1)}%
          </span>
        )}
        {sub && <span className="truncate text-slate-500">{sub}</span>}
      </div>
    </div>
  );
}
