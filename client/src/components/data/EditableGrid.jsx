import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { toast } from 'sonner';
import { AlertCircle, ArrowDown, ArrowUp, Check, Copy, Lock, Plus, Save, Sparkles, Undo2, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { SearchSelect } from '../ui/SearchSelect';
import { errorDetails, errorMessage } from '../../services/api';
import { num } from '../../utils/format';
import { toNumber } from './DataTable';

/**
 * Spreadsheet-style editor.
 * columns: [{ key, header, type: text|number|select|bool|date|lookup|computed, options, source, display(row),
 *             get(row) (computed), width, required, readOnly, align }]
 * Keyboard: arrows / Tab move · Enter or F2 edit · type to overwrite · Delete clears · Esc cancels · Ctrl+S saves.
 * Paste: tab-separated cells copied from Excel are pasted from the active cell (new rows are added).
 */
export function EditableGrid({ columns, rows, onSave, canEdit = true, newRowDefaults = {}, rowLabel = 'row', height = '62vh', onRowOpen }) {
  const [edits, setEdits] = useState({}); // key → { field: value }
  const [newRows, setNewRows] = useState([]);
  const [active, setActive] = useState({ r: 0, c: 0 });
  const [editing, setEditing] = useState(null); // { r, c, value }
  const [errors, setErrors] = useState({}); // key → { field: message }
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [anchor, setAnchor] = useState(null); // start of a multi-cell selection (Shift / drag)
  const [sort, setSort] = useState(null); // { key, desc } — display order only, like Excel
  const dragging = useRef(false);
  const wrap = useRef(null);
  const tmp = useRef(0);
  useEffect(() => { const up = () => { dragging.current = false; }; window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up); }, []);

  const editable = (col) => canEdit && !col.readOnly && col.type !== 'computed';
  const sortValue = (row, col) => {
    if (col.type === 'lookup') return col.display ? col.display(row) : row[col.key];
    if (col.type === 'select') return (col.options || []).find((o) => String(o.value) === String(row[col.key]))?.label ?? row[col.key];
    return col.type === 'computed' ? (col.get ? col.get(row) : row[col.key]) : row[col.key];
  };
  const sortedRows = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return rows;
    return [...rows].sort((a, b) => {
      const x = sortValue(a, col); const y = sortValue(b, col);
      const xe = x === null || x === undefined || x === ''; const ye = y === null || y === undefined || y === '';
      if (xe || ye) return xe && ye ? 0 : xe ? 1 : -1;
      const nx = toNumber(x); const ny = toNumber(y);
      const d = nx !== null && ny !== null ? nx - ny : String(x).localeCompare(String(y), 'en-IN', { numeric: true, sensitivity: 'base' });
      return sort.desc ? -d : d;
    });
  }, [rows, sort, columns]); // eslint-disable-line react-hooks/exhaustive-deps
  const allRows = useMemo(() => [...sortedRows, ...newRows], [sortedRows, newRows]);
  const keyOf = (row) => (row.id ? `id:${row.id}` : row.__tmp);
  const valueOf = useCallback((row, col) => {
    const e = edits[keyOf(row)];
    if (e && col.key in e) return e[col.key];
    if (col.type === 'computed') return col.get ? col.get(row) : row[col.key];
    return row[col.key];
  }, [edits]);
  const dirtyCount = Object.keys(edits).length + newRows.filter((r) => !edits[r.__tmp]).length;

  useEffect(() => { setActive((a) => ({ r: Math.min(a.r, Math.max(0, allRows.length - 1)), c: a.c })); }, [allRows.length]);

  const setCell = (row, col, value) => {
    const k = keyOf(row);
    setEdits((prev) => {
      const orig = row.__tmp ? undefined : row[col.key];
      const next = { ...(prev[k] || {}), [col.key]: value };
      if (!row.__tmp && String(orig ?? '') === String(value ?? '')) delete next[col.key];
      const out = { ...prev };
      if (Object.keys(next).length) out[k] = next; else delete out[k];
      return out;
    });
    setErrors((prev) => { if (!prev[k]?.[col.key]) return prev; const e = { ...prev[k] }; delete e[col.key]; return { ...prev, [k]: e }; });
  };

  const addRow = () => {
    const t = `tmp:${++tmp.current}`;
    setNewRows((n) => [...n, { __tmp: t, ...newRowDefaults }]);
    setTimeout(() => { setActive({ r: rows.length + newRows.length, c: columns.findIndex(editable) }); wrap.current?.focus(); }, 0);
    return t;
  };

  const discard = () => { setEdits({}); setNewRows([]); setErrors({}); setEditing(null); };

  const coerce = (col, v) => {
    if (v === '' || v === undefined) return null;
    if (col.type === 'number') return v === null ? null : Number(String(v).replace(/,/g, ''));
    if (col.type === 'bool') return v === true || v === 'true';
    return v;
  };

  const save = async () => {
    if (!dirtyCount || saving) return;
    const payload = [];
    const keys = [];
    for (const row of allRows) {
      const k = keyOf(row);
      const e = edits[k];
      if (row.__tmp) {
        const base = { ...newRowDefaults, ...(e || {}) };
        const out = {};
        for (const [f, v] of Object.entries(base)) { if (f.includes('__')) continue; const col = columns.find((c) => c.key === f); out[f] = col ? coerce(col, v) : v; }
        payload.push(out); keys.push(k);
      } else if (e) {
        const out = { id: row.id };
        for (const [f, v] of Object.entries(e)) { if (f.includes('__')) continue; out[f] = coerce(columns.find((c) => c.key === f), v); }
        payload.push(out); keys.push(k);
      }
    }
    setSaving(true);
    try {
      await onSave(payload);
      discard();
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
      toast.success(`Saved ${payload.length} ${rowLabel}${payload.length > 1 ? 's' : ''}`);
    } catch (err) {
      const det = errorDetails(err);
      if (det?.rows) {
        const map = {};
        for (const r of det.rows) {
          const k = keys[r.index];
          map[k] = Object.fromEntries((r.issues || []).map((i) => [i.path || '_row', i.message]));
        }
        setErrors(map);
      }
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const move = (dr, dc, extend = false) => {
    if (extend) setAnchor((an) => an || active); else setAnchor(null);
    setActive((a) => ({ r: Math.max(0, Math.min(allRows.length - 1, a.r + dr)), c: Math.max(0, Math.min(columns.length - 1, a.c + dc)) }));
  };

  // ───── selection: Sum / Average / Count like the Excel status bar, Ctrl + C copies ─────
  const rect = anchor ? { r1: Math.min(anchor.r, active.r), r2: Math.max(anchor.r, active.r), c1: Math.min(anchor.c, active.c), c2: Math.max(anchor.c, active.c) } : null;
  const inSel = (r, c) => !!rect && r >= rect.r1 && r <= rect.r2 && c >= rect.c1 && c <= rect.c2;
  const selCells = useMemo(() => {
    if (!rect) return [];
    const out = [];
    for (let r = rect.r1; r <= rect.r2; r += 1) for (let c = rect.c1; c <= rect.c2; c += 1) if (allRows[r]) out.push({ r, c, v: valueOf(allRows[r], columns[c]) });
    return out;
  }, [rect?.r1, rect?.r2, rect?.c1, rect?.c2, allRows, valueOf, columns]); // eslint-disable-line react-hooks/exhaustive-deps
  const selNums = selCells.map((x) => toNumber(x.v)).filter((n) => n !== null);
  const selSum = selNums.reduce((a, n) => a + n, 0);
  const copySel = () => {
    const cells = rect ? selCells : [{ r: active.r, c: active.c, v: allRows[active.r] ? valueOf(allRows[active.r], columns[active.c]) : '' }];
    const lines = [];
    cells.forEach(({ r, c }) => { const i = r - (rect ? rect.r1 : active.r); lines[i] = lines[i] || []; const d = renderDisplay(allRows[r], columns[c]); lines[i].push(typeof d === 'object' ? (valueOf(allRows[r], columns[c]) ? 'TRUE' : 'FALSE') : String(d ?? '')); });
    navigator.clipboard?.writeText(lines.map((l) => l.join('\t')).join('\n')).then(() => toast.success(`Copied ${cells.length} cell${cells.length > 1 ? 's' : ''}`)).catch(() => {});
  };

  const startEdit = (r, c, initial) => {
    const col = columns[c];
    const row = allRows[r];
    if (!row || !editable(col)) return;
    if (col.type === 'bool') { setCell(row, col, !valueOf(row, col)); return; }
    setEditing({ r, c, value: initial !== undefined ? initial : valueOf(row, col) ?? '' });
  };
  const commitEdit = (dr = 0, dc = 0) => {
    if (!editing) return;
    const row = allRows[editing.r];
    const col = columns[editing.c];
    setCell(row, col, editing.value === '' ? null : editing.value);
    setEditing(null);
    move(dr, dc);
    setTimeout(() => wrap.current?.focus(), 0);
  };

  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (editing) {
      if (e.key === 'Enter') { e.preventDefault(); commitEdit(1, 0); }
      else if (e.key === 'Tab') { e.preventDefault(); commitEdit(0, e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { setEditing(null); wrap.current?.focus(); }
      return;
    }
    const { r, c } = active;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); copySel(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setAnchor({ r: 0, c: 0 }); setActive({ r: allRows.length - 1, c: columns.length - 1 }); return; }
    if (e.key === 'Escape') { setAnchor(null); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1, 0, e.shiftKey); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1, 0, e.shiftKey); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); move(0, -1, e.shiftKey); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); move(0, 1, e.shiftKey); }
    else if (e.key === 'Tab') { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(r, c); }
    else if (e.key === ' ' && columns[c]?.type === 'bool') { e.preventDefault(); startEdit(r, c); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && editable(columns[c]) && allRows[r]) { e.preventDefault(); setCell(allRows[r], columns[c], null); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && ['text', 'number', 'date'].includes(columns[c]?.type || 'text')) { e.preventDefault(); startEdit(r, c, e.key); }
  };

  const onPaste = (e) => {
    if (editing || !canEdit) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, '').split('\n').filter((l, i, a) => l !== '' || i < a.length - 1);
    const grid = lines.map((l) => l.split('\t'));
    let created = 0;
    let skipped = 0;
    const extra = [];
    const needRows = active.r + grid.length - allRows.length;
    for (let i = 0; i < needRows; i++) { const t = `tmp:${++tmp.current}`; extra.push({ __tmp: t, ...newRowDefaults }); created++; }
    const target = [...allRows, ...extra];
    if (extra.length) setNewRows((n) => [...n, ...extra]);
    grid.forEach((cells, i) => {
      cells.forEach((raw, j) => {
        const col = columns[active.c + j];
        const row = target[active.r + i];
        if (!col || !row || !editable(col)) { skipped++; return; }
        let v = raw.trim();
        if (col.type === 'select') {
          const opt = (col.options || []).find((o) => String(o.value).toLowerCase() === v.toLowerCase() || String(o.label).toLowerCase() === v.toLowerCase());
          if (!opt && v) { skipped++; return; }
          v = opt ? opt.value : null;
        } else if (col.type === 'bool') v = ['yes', 'y', 'true', '1'].includes(v.toLowerCase());
        else if (col.type === 'lookup') { if (!/^\d+$/.test(v)) { skipped++; return; } v = Number(v); }
        else if (col.type === 'number') v = v.replace(/,/g, '');
        setCell(row, col, v === '' ? null : v);
      });
    });
    toast.info(`Pasted ${grid.length} row(s)${created ? `, ${created} new` : ''}${skipped ? ` · ${skipped} cell(s) skipped (read-only, lookup or unknown value)` : ''}`);
  };

  const renderDisplay = (row, col) => {
    const v = valueOf(row, col);
    if (col.type === 'bool') return <input type="checkbox" readOnly checked={!!v} tabIndex={-1} className="pointer-events-none accent-brand-700" />;
    if (col.type === 'select') return (col.options || []).find((o) => String(o.value) === String(v))?.label ?? v ?? '';
    if (col.type === 'lookup') {
      const e = edits[keyOf(row)];
      if (e && col.key in e) return e[`${col.key}__label`] || (v ? `#${v}` : '');
      return col.display ? col.display(row) : v;
    }
    if (col.type === 'number' || (col.type === 'computed' && typeof v === 'number')) return v === null || v === undefined || v === '' ? '' : num(v, col.dp ?? 3);
    if (col.type === 'date') return v ? String(v).slice(0, 10) : '';
    return v ?? '';
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/50">
        {canEdit && <Button size="sm" icon={Plus} onClick={addRow}>Add {rowLabel}</Button>}
        {canEdit && <span className="hidden text-[11px] text-slate-500 lg:inline">Click a cell, then type · <span className="kbd">Enter</span> edit · <span className="kbd">Tab</span>/<span className="kbd">←↑→↓</span> move · <span className="kbd">Ctrl</span>+<span className="kbd">V</span> paste from Excel · <span className="kbd">Ctrl</span>+<span className="kbd">S</span> save</span>}
        <div className="ml-auto flex items-center gap-2">
          {savedFlash && <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600"><Check className="size-3.5" />All changes saved</span>}
          {dirtyCount > 0 && <span className="chip bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{dirtyCount} unsaved</span>}
          {dirtyCount > 0 && <Button size="sm" variant="ghost" icon={Undo2} onClick={discard}>Discard</Button>}
          {canEdit && <Button size="sm" variant="primary" icon={Save} loading={saving} disabled={!dirtyCount} onClick={save}>Save changes</Button>}
        </div>
      </div>
      <div ref={wrap} tabIndex={0} onKeyDown={onKeyDown} onPaste={onPaste} className="min-h-0 overflow-auto outline-none" style={{ maxHeight: height }}>
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className="table-head w-10 border-b border-r border-slate-200 px-2 py-2 text-center dark:border-slate-800">#</th>
              {columns.map((c) => (
                <th key={c.key} style={{ minWidth: c.width || 120 }} title="Click to sort (A→Z, Z→A, off)"
                  onClick={() => setSort((s0) => (s0?.key !== c.key ? { key: c.key, desc: false } : !s0.desc ? { key: c.key, desc: true } : null))}
                  className={clsx('table-head cursor-pointer select-none border-b border-r border-slate-200 px-2 py-2 hover:text-slate-800 dark:border-slate-800 dark:hover:text-slate-200', c.align === 'right' && 'text-right', sort?.key === c.key && 'text-brand-700 dark:text-brand-300')}>
                  <span className="inline-flex items-center gap-1">
                    {c.header}{c.required && <span className="text-rose-500">*</span>}
                    {sort?.key === c.key && (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                    {c.type === 'computed' && <Sparkles className="size-3 text-brand-500" title="Calculated by the system" />}
                    {c.readOnly && c.type !== 'computed' && <Lock className="size-3 text-slate-400" />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {allRows.map((row, r) => {
              const k = keyOf(row);
              const rowErr = errors[k];
              const isNew = !!row.__tmp;
              return (
                <tr key={k} className={clsx(isNew && 'bg-emerald-50/40 dark:bg-emerald-950/10')}>
                  <td className="border-b border-r border-slate-100 px-2 text-center text-[11px] text-slate-400 dark:border-slate-800" onDoubleClick={() => row.id && onRowOpen?.(row)}>
                    {rowErr ? <AlertCircle className="mx-auto size-3.5 text-rose-500" title={Object.values(rowErr).join('\n')} /> : isNew ? <span className="font-semibold text-emerald-600">new</span> : r + 1}
                  </td>
                  {columns.map((col, c) => {
                    const isActive = active.r === r && active.c === c;
                    const isEditing = editing && editing.r === r && editing.c === c;
                    const dirty = edits[k] && col.key in edits[k];
                    const err = rowErr?.[col.key];
                    return (
                      <td key={col.key}
                        onMouseDown={(e) => {
                          if (isEditing) return;
                          if (editing) commitEdit();
                          if (e.shiftKey) { setAnchor((an) => an || active); } else { setAnchor({ r, c }); dragging.current = true; }
                          setActive({ r, c });
                        }}
                        onMouseEnter={() => { if (dragging.current) setActive({ r, c }); }}
                        onDoubleClick={() => startEdit(r, c)}
                        title={err || undefined}
                        className={clsx('relative h-8 border-b border-r border-slate-100 px-2 dark:border-slate-800',
                          !editable(col) && 'bg-slate-50/70 text-slate-500 dark:bg-slate-900/40',
                          dirty && 'bg-amber-50 dark:bg-amber-950/30', err && 'bg-rose-50 dark:bg-rose-950/30',
                          inSel(r, c) && !isActive && 'bg-brand-100/60 dark:bg-brand-900/30',
                          isActive && 'outline outline-2 -outline-offset-2 outline-brand-500',
                          (col.type === 'number' || col.align === 'right') && 'tabular text-right')}>
                        {isEditing ? (
                          col.type === 'select' ? (
                            <select autoFocus className="absolute inset-0 w-full bg-white px-1 text-[13px] outline-none dark:bg-slate-900" value={editing.value ?? ''} onChange={(e) => setEditing({ ...editing, value: e.target.value })} onBlur={() => commitEdit()}>
                              <option value="">—</option>
                              {(col.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          ) : col.type === 'lookup' ? (
                            <div className="absolute inset-0 z-10 min-w-56">
                              <SearchSelect source={col.source} value={editing.value} className="h-8 rounded-none" onChange={(v, opt) => { setCell(row, col, v); setEdits((p) => ({ ...p, [k]: { ...(p[k] || {}), [col.key]: v, [`${col.key}__label`]: opt?.label } })); setEditing(null); setTimeout(() => wrap.current?.focus(), 0); }} />
                            </div>
                          ) : (
                            <input autoFocus type={col.type === 'date' ? 'date' : 'text'} inputMode={col.type === 'number' ? 'decimal' : undefined}
                              className={clsx('absolute inset-0 w-full bg-white px-2 text-[13px] outline-none dark:bg-slate-900', col.type === 'number' && 'text-right')}
                              value={editing.value ?? ''} onChange={(e) => setEditing({ ...editing, value: e.target.value })} onBlur={() => commitEdit()} />
                          )
                        ) : (
                          <span className="block truncate">{renderDisplay(row, col)}</span>
                        )}
                        {err && !isEditing && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-rose-500" />}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {allRows.length === 0 && <tr><td colSpan={columns.length + 1} className="py-10 text-center text-sm text-slate-500">No records — {canEdit ? 'add one or paste rows from Excel.' : 'nothing to show.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {selCells.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-brand-200 bg-brand-50/70 px-3 py-1.5 text-xs text-slate-600 dark:border-brand-900 dark:bg-brand-950/30 dark:text-slate-300">
          {selNums.length > 0 && <span>Average: <b className="tabular text-slate-900 dark:text-white">{num(selSum / selNums.length, 3)}</b></span>}
          <span>Count: <b className="tabular text-slate-900 dark:text-white">{selCells.filter((x) => x.v !== null && x.v !== undefined && x.v !== '').length}</b></span>
          {selNums.length > 0 && <span>Sum: <b className="tabular text-base text-brand-800 dark:text-brand-200">{num(selSum, 3)}</b></span>}
          {selNums.length > 1 && <><span>Min: <b className="tabular">{num(Math.min(...selNums), 3)}</b></span><span>Max: <b className="tabular">{num(Math.max(...selNums), 3)}</b></span></>}
          <span className="ml-auto flex gap-1"><Button size="xs" variant="ghost" icon={Copy} onClick={copySel}>Copy</Button><Button size="xs" variant="ghost" icon={X} onClick={() => setAnchor(null)}>Clear</Button></span>
        </div>
      )}
      {Object.keys(errors).length > 0 && (
        <div className="border-t border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {Object.keys(errors).length} row(s) have errors — hover the red cells for details. Nothing was saved.
        </div>
      )}
    </div>
  );
}
