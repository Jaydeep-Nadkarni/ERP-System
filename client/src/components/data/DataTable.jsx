import { useMemo, useState } from 'react';
import { flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Download, Search } from 'lucide-react';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState, LoadingBlock } from '../ui/Feedback';

/**
 * Columns: [{ key, header, cell?(row) , accessor?(row), align: 'right'|'center', width, sortable=true, hidden, footer?(rows) }]
 * Client mode (default): sorting/filtering/pagination in the browser.
 * Server mode: pass `server={{ page, pageSize, total, onPage, search, onSearch, sort, onSort }}`.
 */
export function DataTable({
  columns, data = [], loading, error, onRetry, onRowClick, rowClassName, server, toolbar, toolbarRight, searchable = true,
  pageSize: initialPageSize = 25, emptyTitle = 'No records', emptyMessage, onExport, dense, stickyFirst, maxHeight, footer = false, getRowId,
}) {
  const [sorting, setSorting] = useState([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [visibility, setVisibility] = useState(() => Object.fromEntries(columns.filter((c) => c.hidden).map((c) => [c.key, false])));
  const [showCols, setShowCols] = useState(false);

  const defs = useMemo(() => columns.map((c) => ({
    id: c.key,
    accessorFn: c.accessor || ((row) => c.key.split('.').reduce((o, k) => o?.[k], row)),
    header: c.header,
    cell: c.cell ? (info) => c.cell(info.row.original, info) : (info) => { const v = info.getValue(); return v === null || v === undefined || v === '' ? <span className="text-slate-300 dark:text-slate-600">—</span> : String(v); },
    enableSorting: c.sortable !== false,
    meta: c,
  })), [columns]);

  const table = useReactTable({
    data,
    columns: defs,
    state: { sorting: server ? [] : sorting, globalFilter: server ? '' : globalFilter, columnVisibility: visibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: server ? undefined : getSortedRowModel(),
    getFilteredRowModel: server ? undefined : getFilteredRowModel(),
    getPaginationRowModel: server ? undefined : getPaginationRowModel(),
    initialState: { pagination: { pageSize: initialPageSize } },
    manualPagination: !!server,
    getRowId,
  });

  const rows = table.getRowModel().rows;
  const total = server ? server.total : table.getFilteredRowModel().rows.length;
  const page = server ? server.page : table.getState().pagination.pageIndex + 1;
  const size = server ? server.pageSize : table.getState().pagination.pageSize;
  const pages = Math.max(1, Math.ceil(total / size));
  const goto = (p) => (server ? server.onPage(p) : table.setPageIndex(p - 1));
  const sortState = server?.sort;

  const headerClick = (col) => {
    if (!col.getCanSort()) return;
    if (server?.onSort) {
      const cur = sortState?.startsWith(`${col.id}:`) ? sortState.split(':')[1] : null;
      server.onSort(cur === 'asc' ? `${col.id}:desc` : cur === 'desc' ? '' : `${col.id}:asc`);
    } else col.toggleSorting();
  };
  const sortDir = (col) => (server ? (sortState?.startsWith(`${col.id}:`) ? sortState.split(':')[1] : null) : col.getIsSorted() || null);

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
      <div className="min-h-0 flex-1 overflow-auto" style={maxHeight ? { maxHeight } : undefined}>
        {loading ? <LoadingBlock rows={6} /> : error ? <ErrorState error={error} onRetry={onRetry} /> : (
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h, i) => {
                    const meta = h.column.columnDef.meta;
                    const dir = sortDir(h.column);
                    return (
                      <th key={h.id} style={{ width: meta.width, minWidth: meta.minWidth }} onClick={() => headerClick(h.column)}
                        className={clsx('table-head border-b border-slate-200 px-3 py-2 dark:border-slate-800', h.column.getCanSort() && 'cursor-pointer select-none hover:text-slate-800 dark:hover:text-slate-200', meta.align === 'right' && 'text-right', meta.align === 'center' && 'text-center', stickyFirst && i === 0 && 'left-0 z-20')}>
                        <span className={clsx('inline-flex items-center gap-1', meta.align === 'right' && 'flex-row-reverse')}>
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {dir === 'asc' && <ArrowUp className="size-3" />}{dir === 'desc' && <ArrowDown className="size-3" />}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={columns.length}><EmptyState title={emptyTitle} message={emptyMessage} /></td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} onClick={onRowClick ? () => onRowClick(r.original) : undefined}
                  className={clsx('group', onRowClick && 'cursor-pointer', rowClassName?.(r.original))}>
                  {r.getVisibleCells().map((cell, i) => {
                    const meta = cell.column.columnDef.meta;
                    return (
                      <td key={cell.id} className={clsx('border-b border-slate-100 px-3 text-slate-700 group-hover:bg-slate-50/80 dark:border-slate-800/70 dark:text-slate-300 dark:group-hover:bg-slate-800/40', dense ? 'py-1.5' : 'py-2.5', meta.align === 'right' && 'tabular text-right', meta.align === 'center' && 'text-center', meta.nowrap !== false && 'whitespace-nowrap', stickyFirst && i === 0 && 'sticky left-0 bg-white dark:bg-slate-900', meta.className)}>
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
                  {table.getVisibleLeafColumns().map((c, i) => {
                    const meta = c.columnDef.meta;
                    const all = server ? data : table.getFilteredRowModel().rows.map((x) => x.original);
                    return <td key={c.id} className={clsx('sticky bottom-0 border-t border-slate-200 bg-slate-50 px-3 py-2 text-[12px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200', meta.align === 'right' && 'tabular text-right')}>{meta.footer ? meta.footer(all) : i === 0 ? 'Total' : ''}</td>;
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>
      {!loading && !error && total > size && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800">
          <span className="tabular">{((page - 1) * size + 1).toLocaleString('en-IN')}–{Math.min(page * size, total).toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</span>
          <div className="flex items-center gap-1">
            {!server && (
              <select className="input h-7 w-20 py-0 text-xs" value={size} onChange={(e) => table.setPageSize(Number(e.target.value))}>
                {[25, 50, 100, 250].map((n) => <option key={n} value={n}>{n} / page</option>)}
              </select>
            )}
            <Button size="xs" variant="ghost" icon={ChevronLeft} disabled={page <= 1} onClick={() => goto(page - 1)} />
            <span className="tabular px-1">{page} / {pages}</span>
            <Button size="xs" variant="ghost" icon={ChevronRight} disabled={page >= pages} onClick={() => goto(page + 1)} />
          </div>
        </div>
      )}
    </div>
  );
}
