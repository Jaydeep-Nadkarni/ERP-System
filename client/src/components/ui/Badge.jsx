import clsx from 'clsx';
import { TONES, statusMeta, SEVERITY } from '../../utils/status';

export function Badge({ tone = 'neutral', children, className, dot }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset', TONES[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current opacity-70" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status, className }) {
  if (!status) return <span className="text-slate-400">—</span>;
  const m = statusMeta(status);
  return <Badge tone={m.tone} className={className} dot>{m.label}</Badge>;
}

export function SeverityBadge({ severity }) {
  const m = SEVERITY[severity] || SEVERITY.INFO;
  return <Badge tone={m.tone}><span className={clsx('size-1.5 rounded-full', m.dot)} />{m.label}</Badge>;
}

/** Progress bar for PO quantities etc. */
export function Progress({ value = 0, max = 100, tone = 'brand', className, label }) {
  const p = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const color = { brand: 'bg-brand-600', success: 'bg-emerald-500', warning: 'bg-amber-500', danger: 'bg-rose-500', violet: 'bg-violet-500' }[tone];
  return (
    <div className={clsx('w-full', className)} title={label || `${p.toFixed(0)}%`}>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={clsx('h-full rounded-full transition-[width] duration-500', color)} style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}
