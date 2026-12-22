import clsx from 'clsx';
import { Sticker, stickerFor, useStickers } from './Stickers';
import { AlertTriangle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { errorMessage } from '../../services/api';

export const Skeleton = ({ className }) => <div className={clsx('animate-pulse rounded-md bg-slate-200/70 dark:bg-slate-800', className)} />;

export function Spinner({ className, label }) {
  return <span className={clsx('inline-flex items-center gap-2 text-sm text-slate-500', className)}><Loader2 className="size-4 animate-spin" />{label}</span>;
}

export function LoadingBlock({ rows = 5, className }) {
  return (
    <div className={clsx('space-y-2.5 p-4', className)}>
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-8" />)}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', message, action, className }) {
  const cute = useStickers();
  return (
    <div className={clsx('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      {cute ? <Sticker name={stickerFor(title, 1)} size={56} rotate={-6} motion="float" className="mb-3" />
        : <div className="mb-3 rounded-xl bg-slate-100 p-3 text-slate-400 dark:bg-slate-800"><Icon className="size-6" /></div>}
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
      {message && <p className="mt-1 max-w-md text-sm text-slate-500">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className, title = 'Could not load this data' }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <div className="mb-3 rounded-xl bg-rose-50 p-3 text-rose-500 dark:bg-rose-950/50"><AlertTriangle className="size-6" /></div>
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
      <p className="mt-1 max-w-md text-sm text-slate-500">{errorMessage(error)}</p>
      {onRetry && <button type="button" onClick={onRetry} className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"><RefreshCw className="size-3.5" />Try again</button>}
    </div>
  );
}

/** Wraps a TanStack Query result: loading / error / empty / content. */
export function QueryState({ query, children, empty, isEmpty, rows }) {
  if (query.isLoading) return <LoadingBlock rows={rows} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (isEmpty?.(query.data)) return empty || <EmptyState />;
  return children(query.data);
}

export function MissingData({ items }) {
  if (!items?.length) return null;
  return (
    <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div>
        <p className="font-semibold">Some indicators need more data</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-800 dark:text-amber-300">{items.map((m) => <li key={m}>{m}</li>)}</ul>
      </div>
    </div>
  );
}
