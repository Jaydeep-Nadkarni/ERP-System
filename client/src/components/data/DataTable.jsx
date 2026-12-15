import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table';
import clsx from 'clsx';
import { ArrowDown, ArrowDownAZ, ArrowUp, ArrowUpZA, ChevronDown, ChevronLeft, ChevronRight, Columns3, Copy, Download, Filter, FilterX, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState, LoadingBlock } from '../ui/Feedback';
import { usePrefs } from '../../context/PrefsContext';

/**
 * Excel-like data table.
 * Columns: [{ key, header, cell?(row), accessor?(row), align: 'right'|'center', width, sortable=true, hidden, footer?(rows), nowrap }]
 * - Every column has an Excel-style menu (▾): sort A→Z / Z→A (smallest → largest for numbers), filter by values or text.
 *   Shift + click on a header adds a second sort level.
 * - Click and drag across cells (Shift = extend, Ctrl = add cells) to see Sum / Average / Count / Min / Max like the Excel status bar.
 *   Ctrl + C copies the selection so it pastes straight into Excel.
 * Client mode (default): sorting / filtering / pagination in the browser.
 * Server mode: `server={{ page, pageSize, total, onPage, onPageSize, search, onSearch, sort, onSort }}` — the server pages the data;
 * sort and filter menus also work on the rows loaded on screen (choose 500 rows per page to work on everything).
 */

const NUM_RE = /^[-−]?\s*₹?\s*[\d,]*\.?\d+\s*(kg|pcs|%|t)?$/i;
/** Number behind a cell value, or null (dates, codes and text are not numbers). */
export function toNumber(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'object' && typeof v.toNumber === 'function') return v.toNumber();
  const s = String(v).trim();
  if (!NUM_RE.test(s) || /^0\d/.test(s.replace(/[-−₹\s]/g, ''))) return null; // "0123" is a code, not a number
  const n = Number(s.replace(/[₹,\s]|kg|pcs|%|t$/gi, '').replace('−', '-'));
  return Number.isFinite(n) ? n : null;
}
const display = (v) => (v === null || v === undefined || v === '' ? '(Blanks)' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'object' ? JSON.stringify(v) : String(v));
const fmt = (n, dp = 2) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: dp }));

const smartSort = (a, b, id) => {
  const x = a.getValue(id); const y = b.getValue(id);
  const xe = x === null || x === undefined || x === ''; const ye = y === null || y === undefined || y === '';
  if (xe || ye) return xe && ye ? 0 : xe ? 1 : -1; // blanks last (like Excel)
  const nx = toNumber(x); const ny = toNumber(y);
  if (nx !== null && ny !== null) return nx - ny;
  return display(x).localeCompare(display(y), 'en-IN', { numeric: true, sensitivity: 'base' });
};
const excelFilter = (row, id, f) => {
  if (!f) return true;
  const v = display(row.getValue(id));
  if (f.values && !f.values.has(v)) return false;
  if (f.text && !v.toLowerCase().includes(f.text.toLowerCase())) return false;
  return true;
};
excelFilter.autoRemove = (f) => !f || (!f.values && !f.text);

/** Excel AutoFilter-style dropdown for one column. */
function ColumnMenu({ column, values, anchor, onClose, numeric, server, onServerSort }) {
  const ref = useRef(null);
  const [q, setQ] = useState('');
  const current = column.getFilterValue();
  const all = useMemo(() => {
    const m = new Map();
    values.forEach((v) => { const d = display(v); m.set(d, (m.get(d) || 0) + 1); });
    return [...m.entries()].sort((a, b) => smartSort({ getValue: () => a[0] }, { getValue: () => b[0] }, 'x')).slice(0, 500);
  }, [values]);
  const [checked, setChecked] = useState(() => new Set(current?.values || all.map(([v]) => v)));
  const [text, setText] = useState(current?.text || '');
  const shown = all.filter(([v]) => v.toLowerCase().includes(q.toLowerCase()));
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    setTimeout(() => document.addEventListener('mousedown', h));
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [onClose]);
  const sort = (desc) => { column.toggleSorting(desc, false); onServerSort?.(desc ? 'desc' : 'asc'); onClose(); };
  const apply = () => {
    const allChecked = checked.size === all.length;
    column.setFilterValue(allChecked && !text ? undefined : { values: allChecked ? null : new Set(checked), text });
    onClose();
  };
  const r = anchor.getBoundingClientRect();
  const left = Math.min(window.innerWidth - 272, Math.max(8, r.left));
  return createPortal(
    <div ref={ref} style={{ position: 'fixed', top: r.bottom + 4, left, zIndex: 80 }}
      className="w-64 rounded-xl border border-slate-200 bg-white p-1.5 text-[13px] shadow-2xl dark:border-slate-700 dark:bg-slate-900">
      <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => sort(false)}>
        <ArrowDownAZ className="size-4 text-slate-500" />{numeric ? 'Sort smallest to largest' : 'Sort A to Z'}
      </button>
      <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => sort(true)}>
        <ArrowUpZA className="size-4 text-slate-500" />{numeric ? 'Sort largest to smallest' : 'Sort Z to A'}
      </button>
      {column.getIsSorted() && (
        <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => { column.clearSorting(); onServerSort?.(null); onClose(); }}>
          <X className="size-4 text-slate-500" />Clear sort
        </button>
      )}
      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
      {current && (
        <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40" onClick={() => { column.setFilterValue(undefined); onClose(); }}>
          <FilterX className="size-4" />Clear filter from “{typeof column.columnDef.header === 'string' ? column.columnDef.header : column.id}”
        </button>
      )}
      <div className="px-1 pb-1 pt-1">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Text contains</p>
        <input className="input h-7 text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. insert" onKeyDown={(e) => e.key === 'Enter' && apply()} />
      </div>
      <div className="px-1">
        <p className="mb-1 mt-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Values{server ? ' (rows on screen)' : ''}</p>
        <div className="relative mb-1"><Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" /><input className="input h-7 pl-7 text-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search values" /></div>
        <div className="max-h-48 overflow-y-auto rounded-md border border-slate-100 py-1 dark:border-slate-800">
          <label className="flex cursor-pointer items-center gap-2 px-2 py-0.5 font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
            <input type="checkbox" className="accent-brand-700" checked={checked.size === all.length} onChange={(e) => setChecked(e.target.checked ? new Set(all.map(([v]) => v)) : new Set())} />(Select all)
          </label>
          {shown.map(([v, c]) => (
            <label key={v} className="flex cursor-pointer items-center gap-2 px-2 py-0.5 hover:bg-slate-50 dark:hover:bg-slate-800">
              <input type="checkbox" className="accent-brand-700" checked={checked.has(v)} onChange={(e) => { const n = new Set(checked); if (e.target.checked) n.add(v); else n.delete(v); setChecked(n); }} />
              <span className="min-w-0 flex-1 truncate">{v}</span><span className="text-[10px] text-slate-400">{c}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex justify-end gap-1 px-1 pb-0.5">
        <Button size="xs" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button size="xs" variant="primary" onClick={apply}>OK</Button>
      </div>
    </div>,
    document.body,
  );
}

export function DataTable({
  columns, data = [], loading, error, onRetry, onRowClick, rowClassName, server, toolbar, toolbarRight, searchable = true,
  pageSize: initialPageSize = 25, emptyTitle = 'No records', emptyMessage, onExport, dense: denseProp, stickyFirst, maxHeight, footer = false, getRowId,
}) {
  const { prefs } = usePrefs();
  const dense = denseProp || prefs.density === 'compact';
  const [sorting, setSorting] = useState([]);
  const [columnFilters, setColumnFilters] = useState([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [visibility, setVisibility] = useState(() => Object.fromEntries(columns.filter((c) => c.hidden).map((c) => [c.key, false])));
  const [showCols, setShowCols] = useState(false);
  const [menu, setMenu] = useState(null); // { column, anchor }

  const hasValue = (c) => !!c.accessor || (c.key !== 'act' && !c.key.startsWith('_') && !(c.cell && c.sortable === false && !c.accessor));
  const defs = useMemo(() => columns.map((c) => ({
    id: c.key,
    accessorFn: c.accessor || ((row) => c.key.split('.').reduce((o, k) => o?.[k], row)),
    header: c.header,
    cell: c.cell ? (info) => c.cell(info.row.original, info) : (info) => { const v = info.getValue(); return v === null || v === undefined || v === '' ? <span className="text-slate-300 dark:text-slate-600">—</span> : String(v); },
    enableSorting: hasValue(c),
    enableColumnFilter: hasValue(c),
    sortingFn: smartSort,
    filterFn: excelFilter,
    meta: c,
  })), [columns]); // eslint-disable-line react-hooks/exhaustive-deps

  const table = useReactTable({
    data,
    columns: defs,
    state: { sorting, columnFilters, globalFilter: server ? '' : globalFilter, columnVisibility: visibility },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: server ? undefined : getPaginationRowModel(),
    initialState: { pagination: { pageSize: initialPageSize } },
    manualPagination: !!server,
    enableMultiSort: true,
    isMultiSortEvent: (e) => e.shiftKey,
    getRowId,
  });

  const rows = table.getRowModel().rows;
  const filteredCount = table.getFilteredRowModel().rows.length;
  const total = server ? server.total : filteredCount;
  const page = server ? server.page : table.getState().pagination.pageIndex + 1;
  const size = server ? server.pageSize : table.getState().pagination.pageSize;
  const pages = Math.max(1, Math.ceil(total / size));
  const goto = (p) => (server ? server.onPage(p) : table.setPageIndex(p - 1));
  const visibleCols = table.getVisibleLeafColumns();

  const serverSort = (col, dir) => {
    if (!server?.onSort || col.columnDef.meta.sortable === false) return;
    server.onSort(dir ? `${col.id}:${dir}` : '');
  };
  const headerClick = (col, e) => {
    if (!col.getCanSort()) return;
    const next = col.getNextSortingOrder();
    col.toggleSorting(undefined, e.shiftKey);
    if (!e.shiftKey) serverSort(col, next || null);
  };

  // ───── Excel-like cell selection ─────
  const [sel, setSel] = useState(null); // { a:[r,c], b:[r,c], extra: Set<"r:c"> }
  const dragging = useRef(false);
  const moved = useRef(false);
  const boxRef = useRef(null);
  useEffect(() => { setSel(null); }, [data, sorting, columnFilters, globalFilter, page]);
  useEffect(() => { const up = () => { dragging.current = false; }; window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up); }, []);
  const inRect = useCallback((r, c) => {
    if (!sel) return false;
    const [r1, r2] = [Math.min(sel.a[0], sel.b[0]), Math.max(sel.a[0], sel.b[0])];
    const [c1, c2] = [Math.min(sel.a[1], sel.b[1]), Math.max(sel.a[1], sel.b[1])];
    return (r >= r1 && r <= r2 && c >= c1 && c <= c2) || sel.extra.has(`${r}:${c}`);
  }, [sel]);
  const cellDown = (e, r, c) => {
    if (e.button !== 0 || e.target.closest('button, a, input, select, textarea, label')) return;
    moved.current = false;
    if (e.shiftKey && sel) { e.preventDefault(); setSel({ ...sel, b: [r, c] }); return; }
    if ((e.ctrlKey || e.metaKey) && sel) {
      e.preventDefault();
      const extra = new Set(sel.extra);
      const [r1, r2] = [Math.min(sel.a[0], sel.b[0]), Math.max(sel.a[0], sel.b[0])];
      const [c1, c2] = [Math.min(sel.a[1], sel.b[1]), Math.max(sel.a[1], sel.b[1])];
      for (let i = r1; i <= r2; i += 1) for (let j = c1; j <= c2; j += 1) extra.add(`${i}:${j}`);
      setSel({ a: [r, c], b: [r, c], extra });
      return;
    }
    dragging.current = true;
    setSel({ a: [r, c], b: [r, c], extra: new Set() });
  };
  const cellEnter = (r, c) => {
    if (!dragging.current || !sel) return;
    if (sel.b[0] !== r || sel.b[1] !== c) { moved.current = true; setSel({ ...sel, b: [r, c] }); }
  };
  const selected = useMemo(() => {
    if (!sel) return [];
    const out = [];
    rows.forEach((row, r) => visibleCols.forEach((col, c) => { if (inRect(r, c)) out.push({ r, c, v: row.getValue(col.id), col }); }));
    return out;
  }, [sel, rows, visibleCols, inRect]);
  const stats = useMemo(() => {
    const nums = selected.map((x) => toNumber(x.v)).filter((n) => n !== null);
    const sum = nums.reduce((a, n) => a + n, 0);
    return {
      count: selected.filter((x) => x.v !== null && x.v !== undefined && x.v !== '').length, numCount: nums.length,
      sum, avg: nums.length ? sum / nums.length : null, min: nums.length ? Math.min(...nums) : null, max: nums.length ? Math.max(...nums) : null,
    };
  }, [selected]);
  const copySelection = useCallback(() => {
    if (!selected.length) return;
    const byRow = new Map();
    selected.forEach(({ r, c, v }) => { if (!byRow.has(r)) byRow.set(r, new Map()); byRow.get(r).set(c, v); });
    const cols = [...new Set(selected.map((x) => x.c))].sort((a, b) => a - b);
    const tsv = [...byRow.keys()].sort((a, b) => a - b).map((r) => cols.map((c) => { const v = byRow.get(r).get(c); return v === null || v === undefined ? '' : display(v).replace(/\t|\n/g, ' '); }).join('\t')).join('\n');
    navigator.clipboard?.writeText(tsv).then(() => toast.success(`Copied ${selected.length} cell${selected.length > 1 ? 's' : ''} — paste into Excel`)).catch(() => {});
  }, [selected]);
  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selected.length && !window.getSelection()?.toString()) { e.preventDefault(); copySelection(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && rows.length && document.activeElement === boxRef.current) { e.preventDefault(); setSel({ a: [0, 0], b: [rows.length - 1, visibleCols.length - 1], extra: new Set() }); }
    if (e.key === 'Escape') setSel(null);
  };

  const activeFilters = columnFilters.length;
  const sortLabel = sorting.map((s) => `${(() => { const c = table.getColumn(s.id); return typeof c?.columnDef.header === 'string' ? c.columnDef.header : s.id; })()} ${s.desc ? '↓' : '↑'}`).join(', ');

  return (
    <div className="flex min-h-0 flex-col">
      {(searchable || toolbar || onExport || toolbarRight) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
          {searchable && (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                value={server ? server.search ?? '' : globalFilter}
                onChange={(e) => (server ? server.onSearch?.(e.target.value) : setGlobalFilter(e.target.value))}
                placeholder="Search…"
                className="input h-8 pl-8 text-[13px]"
              />
            </div>
          )}
          {toolbar}
          <div className="ml-auto flex items-center gap-1.5">
            {activeFilters > 0 && <Button size="sm" variant="ghost" icon={FilterX} onClick={() => setColumnFilters([])}>Clear {activeFilters} filter{activeFilters > 1 ? 's' : ''}</Button>}
            {sorting.length > 0 && <Button size="sm" variant="ghost" icon={X} title={`Sorted by ${sortLabel}`} onClick={() => { setSorting([]); server?.onSort?.(''); }}>Clear sort</Button>}
            {toolbarRight}
            <div className="relative">
              <Button size="sm" variant="ghost" icon={Columns3} onClick={() => setShowCols((s) => !s)}>Columns</Button>
              {showCols && (
                <div className="absolute right-0 z-30 mt-1 max-h-72 w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900" onMouseLeave={() => setShowCols(false)}>
                  {table.getAllLeafColumns().map((c) => (
                    <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[13px] hover:bg-slate-50 dark:hover:bg-slate-800">
                      <input type="checkbox" className="accent-brand-700" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />
                      {typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id}
                    </label>
                  ))}
                </div>
              )}
            </div>
            {onExport && (
              <>
                <Button size="sm" variant="ghost" icon={Download} onClick={() => onExport('xlsx')}>Excel</Button>
                <Button size="sm" variant="ghost" onClick={() => onExport('csv')}>CSV</Button>
              </>
            )}
          </div>
        </div>
      )}
      <div ref={boxRef} tabIndex={0} onKeyDown={onKeyDown} className="min-h-0 flex-1 overflow-auto outline-none" style={maxHeight ? { maxHeight } : undefined}>
        {loading ? <LoadingBlock rows={6} /> : error ? <ErrorState error={error} onRetry={onRetry} /> : (
          <table className={clsx('w-full border-separate border-spacing-0 text-[13px]', sel && 'select-none')}>
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h, i) => {
                    const meta = h.column.columnDef.meta;
                    const dir = h.column.getIsSorted();
                    const idx = sorting.length > 1 ? h.column.getSortIndex() : -1;
                    const filtered = h.column.getIsFiltered();
                    const canMenu = h.column.getCanSort() || h.column.getCanFilter();
                    return (
                      <th key={h.id} style={{ width: meta.width, minWidth: meta.minWidth }} onClick={(e) => headerClick(h.column, e)} title={h.column.getCanSort() ? 'Click to sort · Shift + click to add a second sort · ▾ for sort and filter' : undefined}
                        className={clsx('table-head group/th border-b border-slate-200 px-3 py-2 dark:border-slate-800', h.column.getCanSort() && 'cursor-pointer select-none hover:text-slate-800 dark:hover:text-slate-200', meta.align === 'right' && 'text-right', meta.align === 'center' && 'text-center', stickyFirst && i === 0 && 'left-0 z-20', (filtered || dir) && 'text-brand-700 dark:text-brand-300')}>
                        <span className={clsx('inline-flex items-center gap-1', meta.align === 'right' && 'flex-row-reverse')}>
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {dir === 'asc' && <ArrowUp className="size-3" />}{dir === 'desc' && <ArrowDown className="size-3" />}
                          {idx >= 0 && <sup className="text-[9px]">{idx + 1}</sup>}
                          {canMenu && (
                            <button type="button" aria-label="Sort and filter" onClick={(e) => { e.stopPropagation(); setMenu(menu?.column === h.column ? null : { column: h.column, anchor: e.currentTarget }); }}
                              className={clsx('grid size-4 place-items-center rounded border transition', filtered ? 'border-brand-400 bg-brand-100 text-brand-700 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'border-slate-300 bg-white text-slate-400 opacity-0 group-hover/th:opacity-100 dark:border-slate-600 dark:bg-slate-800', menu?.column === h.column && 'opacity-100')}>
                              {filtered ? <Filter className="size-2.5" /> : <ChevronDown className="size-3" />}
                            </button>
                          )}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={visibleCols.length || columns.length}><EmptyState title={activeFilters ? 'No rows match the filters' : emptyTitle} message={activeFilters ? 'Clear a column filter to see more rows.' : emptyMessage} /></td></tr>
              )}
              {rows.map((r, ri) => (
                <tr key={r.id} onClick={onRowClick ? (e) => { if (!moved.current && !e.shiftKey && !e.ctrlKey && !e.metaKey) onRowClick(r.original); } : undefined}
                  className={clsx('group', onRowClick && 'cursor-pointer', rowClassName?.(r.original))}>
                  {r.getVisibleCells().map((cell, i) => {
                    const meta = cell.column.columnDef.meta;
                    const on = sel && inRect(ri, i);
                    return (
                      <td key={cell.id} onMouseDown={(e) => cellDown(e, ri, i)} onMouseEnter={() => cellEnter(ri, i)}
                        className={clsx('border-b border-slate-100 px-3 text-slate-700 dark:border-slate-800/70 dark:text-slate-300', dense ? 'py-1.5' : 'py-2.5', meta.align === 'right' && 'tabular text-right', meta.align === 'center' && 'text-center', meta.nowrap !== false && 'whitespace-nowrap', stickyFirst && i === 0 && 'sticky left-0 bg-white dark:bg-slate-900', meta.className,
                          on ? 'bg-brand-100/70 shadow-[inset_0_0_0_1px_var(--color-brand-400)] dark:bg-brand-900/40' : 'group-hover:bg-slate-50/80 dark:group-hover:bg-slate-800/40')}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            {footer && rows.length > 0 && (
              <tfoot>
                <tr>
                  {visibleCols.map((c, i) => {
                    const meta = c.columnDef.meta;
                    const all = table.getFilteredRowModel().rows.map((x) => x.original);
                    return <td key={c.id} className={clsx('sticky bottom-0 border-t border-slate-200 bg-slate-50 px-3 py-2 text-[12px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200', meta.align === 'right' && 'tabular text-right')}>{meta.footer ? meta.footer(all) : i === 0 ? 'Total' : ''}</td>;
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>
      {/* Excel status bar */}
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-brand-200 bg-brand-50/70 px-3 py-1.5 text-xs text-slate-600 dark:border-brand-900 dark:bg-brand-950/30 dark:text-slate-300">
          {stats.numCount > 0 && <span>Average: <b className="tabular text-slate-900 dark:text-white">{fmt(stats.avg, 3)}</b></span>}
          <span>Count: <b className="tabular text-slate-900 dark:text-white">{stats.count}</b></span>
          {stats.numCount > 0 && <span>Sum: <b className="tabular text-base text-brand-800 dark:text-brand-200">{fmt(stats.sum, 3)}</b></span>}
          {stats.numCount > 1 && <><span>Min: <b className="tabular">{fmt(stats.min, 3)}</b></span><span>Max: <b className="tabular">{fmt(stats.max, 3)}</b></span></>}
          <span className="ml-auto flex items-center gap-1">
            <Button size="xs" variant="ghost" icon={Copy} onClick={copySelection}>Copy</Button>
            <Button size="xs" variant="ghost" icon={X} onClick={() => setSel(null)}>Clear</Button>
          </span>
        </div>
      )}
      {!loading && !error && (total > Math.min(size, 25) || server) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800">
          <span className="tabular">
            {total ? `${((page - 1) * size + 1).toLocaleString('en-IN')}–${Math.min(page * size, total).toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')}` : '0 rows'}
            {server && activeFilters > 0 && ` · filter shows ${filteredCount} of the ${data.length} rows on this page`}
            {!selected.length && <span className="ml-2 hidden text-slate-400 md:inline">Tip: drag across cells to see the sum · Ctrl + C to copy</span>}
          </span>
          <div className="flex items-center gap-1">
            <select className="input h-7 w-24 py-0 text-xs" value={size} onChange={(e) => (server ? server.onPageSize?.(Number(e.target.value)) : table.setPageSize(Number(e.target.value)))} disabled={server && !server.onPageSize}>
              {[25, 50, 100, 250, 500].map((n) => <option key={n} value={n}>{n} / page</option>)}
            </select>
            <Button size="xs" variant="ghost" icon={ChevronLeft} disabled={page <= 1} onClick={() => goto(page - 1)} />
            <span className="tabular px-1">{page} / {pages}</span>
            <Button size="xs" variant="ghost" icon={ChevronRight} disabled={page >= pages} onClick={() => goto(page + 1)} />
          </div>
        </div>
      )}
      {menu && <ColumnMenu key={menu.column.id} column={menu.column} anchor={menu.anchor} values={table.getCoreRowModel().rows.map((r) => r.getValue(menu.column.id))} server={!!server} onClose={() => setMenu(null)}
        numeric={table.getCoreRowModel().rows.slice(0, 50).some((r) => toNumber(r.getValue(menu.column.id)) !== null)}
        onServerSort={(dir) => serverSort(menu.column, dir)} />}
    </div>
  );
}
