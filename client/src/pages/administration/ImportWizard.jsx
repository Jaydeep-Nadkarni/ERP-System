import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Download, FileSpreadsheet, History, RotateCcw, Upload, Eye } from 'lucide-react';
import { get, post, upload, errorMessage, download } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut } from '../../hooks/useApi';
import { Card } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge, Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input, Select } from '../../components/ui/Field';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { LoadingBlock, EmptyState } from '../../components/ui/Feedback';
import { Segmented } from '../../components/ui/Layout';
import { dateTime, num } from '../../utils/format';
import { toast } from 'sonner';

const STEPS = ['Upload', 'Sheet & target', 'Map columns', 'Preview', 'Result'];

export function ImportWizard() {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [inspect, setInspect] = useState(null);
  const [sheet, setSheet] = useState('');
  const [target, setTarget] = useState('');
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState({});
  const [options, setOptions] = useState({});
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState('');
  const [dupPolicy, setDupPolicy] = useState('skip');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [result, setResult] = useState(null);
  const targets = useQuery({ queryKey: ['imports', 'targets'], queryFn: () => get('/imports/targets') });
  const t = targets.data?.find((x) => x.key === target);
  const sh = inspect?.sheets.find((s) => s.name === sheet);

  useEffect(() => {
    if (!t) return;
    setOptions(Object.fromEntries(t.options.map((o) => [o.key, o.default ?? ''])));
  }, [target]); // eslint-disable-line

  const doInspect = async () => {
    setBusy(true);
    try {
      const r = await upload('/imports/inspect', file);
      setInspect(r);
      const first = r.sheets.find((s) => s.suggestedTargets.length) || r.sheets[0];
      setSheet(first.name);
      setHeaderRow(first.headerRow);
      setTarget(first.suggestedTargets[0] || '');
      setStep(1);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  const toMapping = async () => {
    setBusy(true);
    try {
      const headers = (sh.preview[headerRow - 1] || []);
      const m = await post('/imports/suggest-mapping', { target, headers });
      setMapping(m);
      setStep(2);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  const doPreview = async () => {
    setBusy(true);
    try {
      const r = await post('/imports/preview', { token: inspect.token, sheetName: sheet, target, headerRow, mapping, options });
      setPreview(r);
      setStep(3);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  const doCommit = async () => {
    setBusy(true);
    try {
      const r = await post(`/imports/${preview.batchId}/commit`, { duplicatePolicy: dupPolicy, confirmOverwrite });
      setResult(r);
      setStep(4);
      toast.success(`Import finished: ${r.successRows} imported, ${r.failedRows} failed, ${r.skippedRows} skipped`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  const reset = () => { setStep(0); setFile(null); setInspect(null); setPreview(null); setResult(null); setMapping({}); };
  const headers = sh ? (sh.preview[headerRow - 1] || []) : [];
  const rows = useMemo(() => (preview?.rows || []).filter((r) => !filter || r.status === filter), [preview, filter]);

  return (
    <div className="space-y-4">
      <ol className="flex flex-wrap items-center gap-2 text-xs">
        {STEPS.map((s, i) => (
          <li key={s} className={clsx('flex items-center gap-2 rounded-full px-3 py-1 font-medium', i === step ? 'bg-brand-700 text-white' : i < step ? 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800')}>
            <span className="tabular">{i + 1}</span>{s}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <Card title="Upload an Excel workbook" subtitle="The file is read on the server; nothing is written to the ERP until you confirm the preview. Your original workbook is never modified.">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-12 text-center hover:border-brand-400 hover:bg-brand-50/30 dark:border-slate-700 dark:hover:bg-brand-950/20">
            <FileSpreadsheet className="size-10 text-brand-600" />
            <span className="mt-3 text-sm font-semibold">{file ? file.name : 'Choose .xlsx / .xls / .csv file'}</span>
            <span className="mt-1 text-xs text-slate-500">{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : 'Up to 60 MB · large formatted ranges are handled'}</span>
            <input type="file" accept=".xlsx,.xls,.xlsm,.csv" className="hidden" onChange={(e) => setFile(e.target.files[0] || null)} />
          </label>
          <div className="mt-4 flex justify-end"><Button variant="primary" icon={Upload} disabled={!file} loading={busy} onClick={doInspect}>Read workbook</Button></div>
        </Card>
      )}

      {step === 1 && inspect && (
        <Card title={`${inspect.fileName} — ${inspect.sheets.length} worksheet(s)`} subtitle="Pick a worksheet and what it contains. Suggested targets are based on the sheet name.">
          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            <ul className="space-y-1">
              {inspect.sheets.map((s) => (
                <li key={s.name}>
                  <button type="button" onClick={() => { setSheet(s.name); setHeaderRow(s.headerRow); setTarget(s.suggestedTargets[0] || ''); }} className={clsx('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px]', sheet === s.name ? 'bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-200' : 'hover:bg-slate-50 dark:hover:bg-slate-800')}>
                    <span className="truncate">{s.name}{s.hidden && <span className="ml-1 text-[10px] text-slate-400">(hidden)</span>}</span>
                    <span className="tabular text-[11px] text-slate-400">{num(s.rowCount, 0)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Import as" className="sm:col-span-2">
                  <Select value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Choose what this sheet contains" options={(targets.data || []).map((x) => ({ value: x.key, label: `${x.label}${x.allowed ? '' : ' — no permission'}` }))} />
                </Field>
                <Field label="Header row"><Input type="number" min={1} value={headerRow} onChange={(e) => setHeaderRow(Number(e.target.value) || 1)} /></Field>
              </div>
              {sh?.truncated && <p className="text-xs text-amber-700">Only the first 50,000 rows are read from this sheet.</p>}
              <div className="max-h-80 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="text-[12px]">
                  <tbody>
                    {sh?.preview.map((r, i) => (
                      <tr key={i} className={clsx(i + 1 === headerRow ? 'bg-brand-50 font-semibold dark:bg-brand-950' : '', 'border-b border-slate-100 dark:border-slate-800')}>
                        <td className="sticky left-0 bg-slate-50 px-2 text-[10px] text-slate-400 dark:bg-slate-900">{i + 1}</td>
                        {r.slice(0, 24).map((c, j) => <td key={j} className="max-w-48 truncate whitespace-nowrap px-2 py-1">{c}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className="mt-4 flex justify-between"><Button icon={ArrowLeft} variant="ghost" onClick={reset}>Start over</Button><Button variant="primary" iconRight={ArrowRight} disabled={!target || !t?.allowed} loading={busy} onClick={toMapping}>Map columns</Button></div>
        </Card>
      )}

      {step === 2 && t && (
        <Card title={`Map columns → ${t.label}`} subtitle="Each ERP field is matched to a column of the worksheet. Pre-filled from the workbook's column names — check and adjust.">
          <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
            {t.fields.map((f) => (
              <Field key={f.key} label={f.label} required={f.required} hint={`Recognised headers: ${f.aliases.slice(0, 3).join(', ')}`}>
                <Select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value === '' ? null : Number(e.target.value) })} placeholder="— not imported —"
                  options={headers.map((h, i) => ({ value: i, label: `${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''} · ${h || '(blank header)'}` })).filter((o) => o.label)} invalid={f.required && (mapping[f.key] === undefined || mapping[f.key] === null)} />
              </Field>
            ))}
          </div>
          {t.options.length > 0 && (
            <div className="mt-6 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Import options</h4>
              <div className="grid gap-3 md:grid-cols-2">
                {t.options.map((o) => (
                  o.type === 'bool' ? <Checkbox key={o.key} label={o.label} checked={!!options[o.key]} onChange={(e) => setOptions({ ...options, [o.key]: e.target.checked })} />
                    : o.type === 'select' ? <Field key={o.key} label={o.label}><Select value={options[o.key] ?? ''} onChange={(e) => setOptions({ ...options, [o.key]: e.target.value })} options={o.choices} /></Field>
                      : <Field key={o.key} label={o.label} required={o.required}><Input type={o.type === 'date' ? 'date' : o.type === 'month' ? 'month' : 'text'} value={options[o.key] ?? ''} onChange={(e) => setOptions({ ...options, [o.key]: e.target.value })} /></Field>
                ))}
              </div>
            </div>
          )}
          <div className="mt-4 flex justify-between"><Button icon={ArrowLeft} variant="ghost" onClick={() => setStep(1)}>Back</Button><Button variant="primary" icon={Eye} loading={busy} onClick={doPreview}>Validate & preview</Button></div>
        </Card>
      )}

      {step === 3 && preview && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            {[['total', 'Rows', 'neutral'], ['VALID', 'Valid', 'success'], ['WARNING', 'Warnings', 'warning'], ['DUPLICATE', 'Duplicates', 'violet'], ['ERROR', 'Errors', 'danger'], ['SKIP', 'Skipped', 'neutral']].map(([k, l, tone]) => (
              <button key={k} type="button" onClick={() => setFilter(k === 'total' ? '' : k)} className={clsx('card p-3 text-left', filter === k && 'ring-2 ring-brand-500')}>
                <div className="text-[11px] uppercase tracking-wide text-slate-500">{l}</div><div className="tabular text-2xl font-semibold"><Badge tone={tone}>{num(preview.summary[k] || 0, 0)}</Badge></div>
              </button>
            ))}
          </div>
          {(preview.missingRequired.length > 0 || preview.unmappedHeaders.length > 0) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mr-1 inline size-4" />
              {preview.missingRequired.length > 0 && <span><b>Required fields not mapped:</b> {preview.missingRequired.join(', ')}. </span>}
              {preview.unmappedHeaders.length > 0 && <span><b>Columns not imported:</b> {preview.unmappedHeaders.join(', ')} (calculated columns such as box weight or MONTH are recalculated by the ERP).</span>}
            </div>
          )}
          <Card noPad title="Row-by-row preview" subtitle={`Showing up to 500 rows · batch #${preview.batchId} · nothing has been written yet`}>
            <DataTable data={rows} pageSize={50} dense columns={[
              { key: 'rowNumber', header: 'Row', align: 'right' }, { key: 'status', header: 'Result', cell: (r) => <StatusBadge status={r.status} /> },
              ...preview.fields.slice(0, 7).map((f) => ({ key: `v_${f.key}`, header: f.label, accessor: (r) => { const v = r.values[f.key]; return v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v).slice(0, 10) === String(v).slice(0, 10) && /^\d{4}-\d{2}-\d{2}T/.test(String(v)) ? String(v).slice(0, 10) : String(v); } })),
              { key: 'calc', header: 'Calculated', nowrap: false, accessor: (r) => Object.entries(r.calc || {}).filter(([k]) => !['customerKey'].includes(k)).map(([k, v]) => `${k}: ${v instanceof Object ? JSON.stringify(v) : String(v).slice(0, 10)}`).join(' · ') },
              { key: 'messages', header: 'Messages', nowrap: false, accessor: (r) => r.messages.join('; ') },
            ]} />
          </Card>
          <Card title="Confirm import">
            <div className="space-y-3 text-sm">
              <p>Valid and warning rows will be imported in one transaction. Errors are reported and <b>not</b> imported; nothing is silently discarded — every row appears in the import report.</p>
              {preview.summary.DUPLICATE > 0 && (
                <div className="rounded-lg border border-violet-200 p-3 dark:border-violet-900">
                  <div className="mb-2 font-medium">{preview.summary.DUPLICATE} duplicate row(s) found</div>
                  <Segmented value={dupPolicy} onChange={setDupPolicy} options={[{ value: 'skip', label: 'Skip duplicates (keep ERP data)' }, { value: 'update', label: 'Update existing master records' }]} />
                  {dupPolicy === 'update' && <Checkbox className="mt-2" label="I confirm that existing master data may be overwritten with values from this file" checked={confirmOverwrite} onChange={(e) => setConfirmOverwrite(e.target.checked)} />}
                </div>
              )}
            </div>
            <div className="mt-4 flex justify-between"><Button icon={ArrowLeft} variant="ghost" onClick={() => setStep(2)}>Back to mapping</Button>
              <Button variant="primary" icon={CheckCircle2} loading={busy} disabled={(dupPolicy === 'update' && !confirmOverwrite) || preview.missingRequired.length > 0} onClick={doCommit}>Import {num((preview.summary.VALID || 0) + (preview.summary.WARNING || 0), 0)} row(s)</Button></div>
          </Card>
        </>
      )}

      {step === 4 && result && (
        <Card title={`Import #${result.id} — ${result.status}`} subtitle={`${result.fileName} / ${result.sheetName} → ${result.target}`}>
          <div className="grid grid-cols-3 gap-4 text-center">
            <div><div className="tabular text-3xl font-semibold text-emerald-600">{result.successRows}</div><div className="text-xs text-slate-500">imported</div></div>
            <div><div className="tabular text-3xl font-semibold text-rose-600">{result.failedRows}</div><div className="text-xs text-slate-500">failed</div></div>
            <div><div className="tabular text-3xl font-semibold text-slate-500">{result.skippedRows}</div><div className="text-xs text-slate-500">skipped</div></div>
          </div>
          <div className="mt-5 flex flex-wrap justify-between gap-2"><Button icon={Download} onClick={() => download(`/imports/${result.id}/report`, {}, `import-${result.id}`)}>Download detailed report</Button><Button variant="primary" onClick={reset}>Import another sheet</Button></div>
        </Card>
      )}
    </div>
  );
}

export function ImportHistory() {
  const canRollback = useCan('import.rollback');
  const q = useQuery({ queryKey: ['imports', 'history'], queryFn: () => get('/imports') });
  const [rb, setRb] = useState(null);
  const [view, setView] = useState(null);
  const detail = useQuery({ queryKey: ['imports', 'detail', view], queryFn: () => get(`/imports/${view}`), enabled: !!view });
  const rollback = useMut(({ id, reason }) => post(`/imports/${id}/rollback`, { reason }), { success: 'Import rolled back', invalidate: [['imports'], ['inventory'], ['po'], ['resource']], onSuccess: () => setRb(null) });
  return (
    <Card noPad title="Import history" icon={History} subtitle="Committed batches can be rolled back: ledger entries are reversed on their original dates, created master records removed, updated ones restored.">
      <DataTable data={q.data || []} loading={q.isLoading} error={q.error} onRowClick={(r) => setView(r.id)} columns={[
        { key: 'id', header: '#', align: 'right' }, { key: 'createdAt', header: 'When', cell: (r) => dateTime(r.createdAt) }, { key: 'fileName', header: 'File' }, { key: 'sheetName', header: 'Sheet' }, { key: 'target', header: 'Target' },
        { key: 'totalRows', header: 'Rows', align: 'right' }, { key: 'successRows', header: 'OK', align: 'right' }, { key: 'failedRows', header: 'Failed', align: 'right' }, { key: 'skippedRows', header: 'Skipped', align: 'right' },
        { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        { key: 'act', header: '', sortable: false, cell: (r) => <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {r.status !== 'PREVIEWED' && <Button size="xs" variant="ghost" icon={Download} onClick={() => download(`/imports/${r.id}/report`, {}, `import-${r.id}`)}>Report</Button>}
          {['COMMITTED', 'PARTIAL'].includes(r.status) && canRollback && <Button size="xs" variant="danger-ghost" icon={RotateCcw} onClick={() => setRb(r)}>Roll back</Button>}
        </div> },
      ]} emptyTitle="No imports yet" />
      <ConfirmDialog open={!!rb} onClose={() => setRb(null)} danger requireReason title={`Roll back import #${rb?.id}?`} message="Everything created by this batch is reversed or removed. Blocked if later dispatches or production depend on imported POs." confirmLabel="Roll back" loading={rollback.isPending} onConfirm={(reason) => rollback.mutate({ id: rb.id, reason })} />
      <Modal open={!!view} onClose={() => setView(null)} size="lg" title={`Import #${view}`} subtitle={detail.data && `${detail.data.fileName} / ${detail.data.sheetName} → ${detail.data.target} · ${detail.data.recordCount} records`}>
        {detail.isLoading ? <LoadingBlock /> : !detail.data?.errors.length ? <EmptyState title="No issues recorded" /> : (
          <DataTable dense data={detail.data.errors} columns={[{ key: 'rowNumber', header: 'Row', align: 'right' }, { key: 'severity', header: 'Outcome', cell: (r) => <StatusBadge status={r.severity} /> }, { key: 'message', header: 'Message', nowrap: false }]} />
        )}
      </Modal>
    </Card>
  );
}
