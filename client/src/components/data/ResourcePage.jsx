import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, History, RotateCcw, Search, Trash2 } from 'lucide-react';
import { get, post, del, download, errorMessage } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { EditableGrid } from './EditableGrid';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Field';
import { Modal, ConfirmDialog } from '../ui/Modal';
import { ErrorState, LoadingBlock } from '../ui/Feedback';
import { useMut } from '../../hooks/useApi';
import { dateTime, titleCase } from '../../utils/format';
import { toast } from 'sonner';

/**
 * Excel-like page for a generic resource (/resources/:resource). Loads up to `pageSize` rows
 * matching the search, edits inline, bulk-saves through the API (validated server-side).
 */
export function ResourcePage({ resource, columns, newRowDefaults, rowLabel, pageSize = 300, filters = {}, toolbar, detail }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [open, setOpen] = useState(null);
  const params = { pageSize, search: search || undefined, onlyDeleted: showDeleted ? 'true' : undefined, ...filters };
  const q = useQuery({ queryKey: ['resource', resource, params], queryFn: () => get(`/resources/${resource}`, params), placeholderData: keepPreviousData });
  const canWrite = q.data?.permissions?.write;
  const save = async (rows) => {
    await post(`/resources/${resource}/bulk/save`, { rows });
    qc.invalidateQueries({ queryKey: ['resource', resource] });
    qc.invalidateQueries({ queryKey: ['lookup'] });
  };
  const total = q.data?.meta?.total || 0;
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" className="input h-8 pl-8 text-[13px]" />
        </div>
        {toolbar}
        <Checkbox label="Show deleted" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} />
        <span className="text-xs text-slate-500">{total.toLocaleString('en-IN')} record(s){total > pageSize ? ` · showing first ${pageSize} — refine the search` : ''}</span>
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" icon={Download} onClick={() => download(`/resources/${resource}`, { ...params, pageSize: undefined, export: 'xlsx' }).catch((e) => toast.error(errorMessage(e)))}>Excel</Button>
          <Button size="sm" variant="ghost" onClick={() => download(`/resources/${resource}`, { ...params, pageSize: undefined, export: 'csv' }).catch((e) => toast.error(errorMessage(e)))}>CSV</Button>
        </div>
      </div>
      {q.isLoading ? <LoadingBlock rows={8} /> : q.isError ? <ErrorState error={q.error} onRetry={q.refetch} /> : (
        <EditableGrid key={`${resource}-${showDeleted}`} columns={columns} rows={q.data.data} canEdit={!!canWrite && !showDeleted} onSave={save} newRowDefaults={newRowDefaults} rowLabel={rowLabel} onRowOpen={setOpen} />
      )}
      <p className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-400 dark:border-slate-800">Double-click a row number to open the record (delete, restore, history).</p>
      <RecordDrawer resource={resource} entity={q.data?.entity} row={open} onClose={() => setOpen(null)} columns={columns} canWrite={canWrite} detail={detail} />
    </div>
  );
}

function RecordDrawer({ resource, entity, row, onClose, columns, canWrite, detail }) {
  const canAudit = useCan('audit.view');
  const [confirm, setConfirm] = useState(false);
  const audit = useQuery({ queryKey: ['audit', resource, row?.id], queryFn: () => get('/admin/audit', { entity, entityId: row.id, pageSize: 30 }), enabled: !!row && canAudit });
  const remove = useMut((reason) => del(`/resources/${resource}/${row.id}`, { reason }), { success: 'Record deleted (it can be restored)', invalidate: [['resource', resource], ['lookup']], onSuccess: () => { setConfirm(false); onClose(); } });
  const restore = useMut(() => post(`/resources/${resource}/${row.id}/restore`), { success: 'Record restored', invalidate: [['resource', resource], ['lookup']], onSuccess: onClose });
  if (!row) return null;
  return (
    <Modal open={!!row} onClose={onClose} side size="md" title={row.name || row.code || row.heatNo || row.assetTag || `Record #${row.id}`} subtitle={row.code || row.employeeCode || undefined}
      footer={canWrite && (row.deletedAt
        ? <Button variant="primary" icon={RotateCcw} loading={restore.isPending} onClick={() => restore.mutate()}>Restore</Button>
        : <Button variant="danger-ghost" icon={Trash2} onClick={() => setConfirm(true)}>Delete</Button>)}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {columns.map((c) => {
          const v = c.type === 'computed' ? (c.get ? c.get(row) : row[c.key]) : c.type === 'lookup' ? (c.display ? c.display(row) : row[c.key]) : row[c.key];
          return <div key={c.key}><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{c.header}</dt><dd className="mt-0.5 text-slate-900 dark:text-slate-100">{v === null || v === undefined || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}</dd></div>;
        })}
        <div><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Created</dt><dd className="mt-0.5">{dateTime(row.createdAt)}</dd></div>
        <div><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Updated</dt><dd className="mt-0.5">{dateTime(row.updatedAt)}</dd></div>
      </dl>
      {detail && <div className="mt-5">{detail(row)}</div>}
      {canAudit && (
        <div className="mt-6">
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><History className="size-3.5" />Change history</h4>
          <ul className="space-y-2">
            {(audit.data?.data || []).filter((a) => a.entityId === String(row.id)).map((a) => (
              <li key={a.id} className="rounded-lg border border-slate-100 p-2.5 text-xs dark:border-slate-800">
                <div className="flex justify-between"><span className="font-semibold">{titleCase(a.action)}</span><span className="text-slate-400">{dateTime(a.createdAt)} · {a.user?.username || 'system'}</span></div>
                {a.after && Object.keys(a.after).length > 0 && a.action.includes('UPDATE') && (
                  <div className="mt-1 space-y-0.5 text-slate-600 dark:text-slate-300">
                    {Object.keys(a.after).slice(0, 8).map((k) => <div key={k}><span className="text-slate-400">{k}:</span> {JSON.stringify(a.before?.[k])} → {JSON.stringify(a.after[k])}</div>)}
                  </div>
                )}
                {a.reason && <div className="mt-1 italic text-slate-500">“{a.reason}”</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} danger requireReason title="Delete record?" message="The record is soft-deleted: it disappears from lists and pickers but its history stays and it can be restored." confirmLabel="Delete" loading={remove.isPending} onConfirm={(r) => remove.mutate(r)} />
    </Modal>
  );
}
