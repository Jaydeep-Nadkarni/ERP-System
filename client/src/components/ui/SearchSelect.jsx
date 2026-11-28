import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, ChevronsUpDown, Loader2, Search, X } from 'lucide-react';
import { get } from '../../services/api';

function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/**
 * Searchable dropdown.
 *  - source="items" → GET /lookups/options/items?search=…  (server search)
 *  - or options=[{ value, label, sub }] (client filter)
 *  - or fetcher(search) → Promise<options>
 */
export function SearchSelect({ value, onChange, source, params, options: staticOptions, fetcher, fetchKey, placeholder = 'Search…', invalid, disabled, clearable = true, className, renderOption, emptyText = 'No matches' }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const btnRef = useRef(null);
  const inputRef = useRef(null);
  const [rect, setRect] = useState(null);
  const debounced = useDebounced(search);
  const remote = !!(source || fetcher);

  const listQ = useQuery({
    queryKey: ['lookup', 'options', source || fetchKey, params, debounced],
    queryFn: () => (fetcher ? fetcher(debounced) : get(`/lookups/options/${source}`, { ...params, search: debounced })),
    enabled: remote && open,
    staleTime: 30_000,
  });
  // resolve label of the current value when not in the list (e.g. after reload)
  const labelQ = useQuery({
    queryKey: ['lookup', 'label', source, value],
    queryFn: () => get(`/lookups/options/${source}`, { ids: value }),
    enabled: !!source && !!value && !fetcher,
    staleTime: 300_000,
  });

  const options = useMemo(() => {
    if (!remote) {
      const s = search.trim().toLowerCase();
      return (staticOptions || []).filter((o) => !s || `${o.label} ${o.sub || ''}`.toLowerCase().includes(s));
    }
    return listQ.data || [];
  }, [remote, staticOptions, search, listQ.data]);

  const selected = useMemo(() => {
    const all = [...(staticOptions || []), ...(listQ.data || []), ...(labelQ.data || [])];
    return all.find((o) => String(o.value) === String(value));
  }, [staticOptions, listQ.data, labelQ.data, value]);

  useEffect(() => { setActive(0); }, [debounced, open]);
  useEffect(() => {
    if (!open) return undefined;
    const place = () => btnRef.current && setRect(btnRef.current.getBoundingClientRect());
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    setTimeout(() => inputRef.current?.focus(), 0);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);

  const choose = (o) => { onChange?.(o ? o.value : null, o || null); setOpen(false); setSearch(''); btnRef.current?.focus(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) choose(options[active]); }
    else if (e.key === 'Escape') { setOpen(false); }
  };

  const below = rect ? window.innerHeight - rect.bottom > 280 : true;
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) { e.preventDefault(); setOpen(true); } }}
        className={clsx('input flex items-center justify-between gap-2 text-left', invalid && 'input-invalid', !selected && 'text-slate-400', className)}
      >
        <span className="min-w-0 flex-1 truncate">{selected ? <span className="text-slate-900 dark:text-slate-100">{selected.label}</span> : placeholder}</span>
        {clearable && selected && !disabled ? (
          <span role="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); choose(null); }} className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"><X className="size-3.5" /></span>
        ) : <ChevronsUpDown className="size-3.5 shrink-0 text-slate-400" />}
      </button>
      {open && rect && createPortal(
        <div className="fixed inset-0 z-[60]" onMouseDown={() => setOpen(false)}>
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
            style={{ left: rect.left, width: Math.max(rect.width, 280), ...(below ? { top: rect.bottom + 4 } : { bottom: window.innerHeight - rect.top + 4 }) }}
          >
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 dark:border-slate-800">
              <Search className="size-4 text-slate-400" />
              <input ref={inputRef} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onKey} placeholder="Type to search…" className="h-10 w-full bg-transparent text-sm outline-none" />
              {listQ.isFetching && <Loader2 className="size-4 animate-spin text-slate-400" />}
            </div>
            <ul className="max-h-64 overflow-y-auto py-1" role="listbox">
              {options.length === 0 && !listQ.isFetching && <li className="px-3 py-6 text-center text-sm text-slate-500">{emptyText}</li>}
              {options.map((o, i) => (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={String(o.value) === String(value)}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                  className={clsx('flex cursor-pointer items-center gap-2 px-3 py-2 text-sm', i === active ? 'bg-brand-50 dark:bg-brand-950/60' : '')}
                >
                  <div className="min-w-0 flex-1">
                    {renderOption ? renderOption(o) : (<>
                      <div className="truncate font-medium text-slate-800 dark:text-slate-100">{o.label}</div>
                      {o.sub && <div className="truncate text-xs text-slate-500">{o.sub}</div>}
                    </>)}
                  </div>
                  {String(o.value) === String(value) && <Check className="size-4 text-brand-600" />}
                </li>
              ))}
            </ul>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
