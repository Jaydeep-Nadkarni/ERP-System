import clsx from 'clsx';
import { Sticker, stickerFor, useStickers } from './Stickers';
import { Link, NavLink } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export function PageHeader({ title, subtitle, breadcrumbs = [], actions, icon: Icon }) {
  const cute = useStickers();
  return (
    <div className="relative mb-5 flex flex-wrap items-end justify-between gap-3">
      {cute && (
        <div className="pointer-events-none absolute -top-3 right-0 hidden items-start gap-1 md:flex" aria-hidden="true">
          <Sticker name={stickerFor(title, 3)} size={34} rotate={-12} motion="float" />
          <Sticker name="sparkle" size={22} rotate={8} motion="float" style={{ animationDelay: '1.2s' }} />
          <Sticker name={stickerFor(title, 6)} size={40} rotate={10} motion="wiggle" />
        </div>
      )}
      <div className="min-w-0">
        {breadcrumbs.length > 0 && (
          <nav className="mb-1.5 flex items-center gap-1 text-xs text-slate-500" aria-label="Breadcrumb">
            {breadcrumbs.map((b, i) => (
              <span key={b.label} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="size-3 text-slate-300" />}
                {b.to ? <Link to={b.to} className="hover:text-slate-800 dark:hover:text-slate-200">{b.label}</Link> : <span>{b.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-2.5">
          {cute ? <Sticker name={stickerFor(title)} size={42} rotate={-8} motion="wiggle" />
            : Icon && <span className="rounded-lg bg-brand-50 p-2 text-brand-700 dark:bg-brand-950 dark:text-brand-300"><Icon className="size-5" /></span>}
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Route-based tabs for departmental workspaces. items: [{ to, label, icon, end }] */
export function NavTabs({ items }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => clsx('-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-medium transition', isActive ? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200')}>
          {Icon && <Icon className="size-4" />}{label}
        </NavLink>
      ))}
    </div>
  );
}

/** State-based segmented control. */
export function Segmented({ value, onChange, options, size = 'sm' }) {
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const l = typeof o === 'string' ? o : o.label;
        return (
          <button key={v} type="button" onClick={() => onChange(v)} className={clsx('rounded-md font-medium transition', size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs', value === v ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function Grid({ cols = 4, children, className }) {
  const c = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 xl:grid-cols-4', 5: 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5', 6: 'sm:grid-cols-3 xl:grid-cols-6' }[cols];
  return <div className={clsx('grid grid-cols-1 gap-4', c, className)}>{children}</div>;
}
