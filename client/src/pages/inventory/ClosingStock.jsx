import { useEffect, useMemo, useState } from 'react';
import { Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { ArrowLeft, Download, Lock, LockOpen, Plus, Save, Trash2, Wand2 } from 'lucide-react';
import { get, post, put, del, download, errorMessage } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut } from '../../hooks/useApi';
import { Card, StatCard } from '../../components/ui/Card';
import { Grid } from '../../components/ui/Layout';
import { DataTable } from '../../components/data/DataTable';
import { Badge } from '../../components/ui/Badge';

const StateBadge = ({ status }) => <Badge tone={status === 'FINAL' ? 'success' : 'warning'} dot>{status === 'FINAL' ? 'Final' : 'Draft'}</Badge>;
import { Button } from '../../components/ui/Button';
import { Field, Input, Checkbox } from '../../components/ui/Field';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { LoadingBlock, ErrorState } from '../../components/ui/Feedback';
import { num, inr, date } from '../../utils/format';

/* ───────────────────────── calculations (same as the server) ───────────────────────── */
const toN = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
function rmCalc(l) {
  const o = toN(l.openingQty), i = toN(l.inwardQty), u = toN(l.usedQty), p = toN(l.physicalQty), r = toN(l.rate);
  const book = o === null && i === null && u === null ? null : (o || 0) + (i || 0) - (u || 0);
  return { book, diff: book !== null && p !== null ? book - p : null, amount: p !== null && r !== null ? p * r : null };
}
function castCalc(l, rate) {
  const q = toN(l.qty), w = toN(l.unitWeight);
  const weight = q !== null && w !== null ? q * w : null;
  return { weight, amount: weight !== null ? weight * (toN(rate) || 0) : null };
}
const lastDayOfPrevMonth = () => dayjs().startOf('month').subtract(1, 'day').format('YYYY-MM-DD');

export default function ClosingStock() {
  return (
    <Routes>
      <Route index element={<ClosingList />} />
      <Route path="new" element={<ClosingEditor />} />
      <Route path=":id" element={<ClosingEditor />} />
    </Routes>
  );
}

/* ───────────────────────── list ───────────────────────── */
function ClosingList() {
  const nav = useNavigate();
  const canEdit = useCan('inventory.verify.create');
  const q = useQuery({ queryKey: ['inventory', 'closing'], queryFn: () => get('/inventory/closing-stock') });
  const latest = q.data?.[0];
  return (
    <div className="space-y-4">
      <Grid cols={4}>
        <StatCard label="Latest closing" value={latest ? date(latest.asOn) : '—'} sub={latest ? `${latest.closingNo} · ${latest.status === 'FINAL' ? 'Final' : 'Draft'}` : 'None yet'} loading={q.isLoading} />
        <StatCard label="Raw material stock" value={latest ? inr(latest.totals.rmValue, 0) : '—'} sub="Physical stock × rate" loading={q.isLoading} />
        <StatCard label="Casting stock" value={latest ? inr(latest.totals.castingValue, 0) : '—'} sub={latest ? `${num(latest.totals.castingWeight, 0)} kg @ ₹${latest.castingRatePerKg}/kg` : ''} loading={q.isLoading} />
        <StatCard label="Total closing stock" value={latest ? inr(latest.totals.totalValue, 0) : '—'} sub="RM + castings" loading={q.isLoading} accent />
      </Grid>
      <Card noPad title="Closing stock statements" subtitle="Month-end raw material and casting stock — entered by hand, with suggestions from the ERP"
        actions={canEdit && <Button variant="primary" size="sm" icon={Plus} onClick={() => nav('new')}>New closing stock</Button>}>
        <DataTable data={q.data || []} loading={q.isLoading} error={q.error} searchable={false} onRowClick={(r) => nav(String(r.id))} columns={[
          { key: 'closingNo', header: 'No.' },
          { key: 'asOn', header: 'As on', cell: (r) => date(r.asOn) },
          { key: 'rm', header: 'RM value', align: 'right', accessor: (r) => r.totals.rmValue, cell: (r) => inr(r.totals.rmValue, 0) },
          { key: 'cw', header: 'Casting weight', align: 'right', accessor: (r) => r.totals.castingWeight, cell: (r) => `${num(r.totals.castingWeight, 0)} kg` },
          { key: 'cv', header: 'Casting value', align: 'right', accessor: (r) => r.totals.castingValue, cell: (r) => inr(r.totals.castingValue, 0) },
          { key: 'tv', header: 'Total', align: 'right', accessor: (r) => r.totals.totalValue, cell: (r) => <b>{inr(r.totals.totalValue, 0)}</b> },
          { key: 'status', header: 'Status', cell: (r) => <StateBadge status={r.status} /> },
          { key: 'remarks', header: 'Remarks' },
        ]} />
      </Card>
    </div>
  );
}

/* ───────────────────────── editor ───────────────────────── */
const blankRm = () => ({ materialId: null, name: '', openingQty: '', inwardQty: '', usedQty: '', physicalQty: '', rate: '', remarks: '' });
const blankCast = () => ({ itemId: null, name: '', customer: '', qty: '', unitWeight: '', remarks: '' });
const fromServer = (v) => (v === null || v === undefined ? '' : String(v));

function ClosingEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const isNew = !id;
  const canEdit = useCan('inventory.verify.create');
  const canFinal = useCan('inventory.verify.approve');
  const masters = useQuery({ queryKey: ['inventory', 'closing', 'masters'], queryFn: () => get('/inventory/closing-stock/masters'), staleTime: 300000 });
  const doc = useQuery({ queryKey: ['inventory', 'closing', id], queryFn: () => get(`/inventory/closing-stock/${id}`), enabled: !isNew });

  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [basis, setBasis] = useState(null);
  const [prefilling, setPrefilling] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [postVer, setPostVer] = useState(false);

  useEffect(() => {
    if (isNew && !form) setForm({ asOn: lastDayOfPrevMonth(), castingRatePerKg: '105', remarks: '', rmLines: [blankRm()], castingLines: [blankCast()] });
  }, [isNew, form]);
  useEffect(() => {
    if (doc.data && !dirty) {
      const d = doc.data;
      setForm({
        asOn: dayjs(d.asOn).format('YYYY-MM-DD'), castingRatePerKg: String(d.castingRatePerKg), remarks: d.remarks || '',
        rmLines: d.rmLines.map((l) => ({ materialId: l.materialId, name: l.name, openingQty: fromServer(l.openingQty), inwardQty: fromServer(l.inwardQty), usedQty: fromServer(l.usedQty), physicalQty: fromServer(l.physicalQty), rate: fromServer(l.rate), remarks: l.remarks || '' })),
        castingLines: d.castingLines.map((l) => ({ itemId: l.itemId, name: l.name, customer: l.customer || '', qty: fromServer(l.qty), unitWeight: fromServer(l.unitWeight), remarks: l.remarks || '' })),
      });
    }
  }, [doc.data, dirty]);

  const locked = !canEdit || doc.data?.status === 'FINAL';
  const matByName = useMemo(() => new Map((masters.data?.materials || []).map((m) => [m.name.trim().toUpperCase(), m])), [masters.data]);
  const itemByName = useMemo(() => new Map((masters.data?.items || []).map((m) => [m.name.trim().toUpperCase(), m])), [masters.data]);

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const setRm = (i, patch) => set({ rmLines: form.rmLines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  const setCast = (i, patch) => set({ castingLines: form.castingLines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  const linkRm = (i, name) => { const m = matByName.get(name.trim().toUpperCase()); setRm(i, { name, materialId: m ? m.id : null }); };
  const linkCast = (i, name) => {
    const it = itemByName.get(name.trim().toUpperCase());
    const l = form.castingLines[i];
    setCast(i, { name, itemId: it ? it.id : null, ...(it && !l.customer ? { customer: it.customer || '' } : {}), ...(it && !l.unitWeight ? { unitWeight: String(it.unitWeight ?? '') } : {}) });
  };

  const body = () => ({
    asOn: form.asOn, castingRatePerKg: form.castingRatePerKg || '0', remarks: form.remarks,
    rmLines: form.rmLines.filter((l) => l.name.trim()).map((l) => ({ ...l, materialId: l.materialId || null })),
    castingLines: form.castingLines.filter((l) => l.name.trim()).map((l) => ({ ...l, itemId: l.itemId || null })),
  });
  const save = useMut(() => (isNew ? post('/inventory/closing-stock', body()) : put(`/inventory/closing-stock/${id}`, body())), {
    success: (r) => `${r.closingNo} saved`, invalidate: [['inventory', 'closing']],
    onSuccess: (r) => { setDirty(false); if (isNew) nav(`../${r.id}`, { replace: true }); },
  });
  const finalize = useMut(() => post(`/inventory/closing-stock/${id}/finalize`, { postVerification: postVer }), { success: 'Closing stock finalised', invalidate: [['inventory']], onSuccess: () => { setConfirm(null); setDirty(false); } });
  const reopen = useMut((reason) => post(`/inventory/closing-stock/${id}/reopen`, { reason }), { success: 'Reopened for editing', invalidate: [['inventory', 'closing']], onSuccess: () => { setConfirm(null); setDirty(false); } });
  const remove = useMut(() => del(`/inventory/closing-stock/${id}`), { success: 'Draft deleted', invalidate: [['inventory', 'closing']], onSuccess: () => nav('..') });

  const prefill = async () => {
    setPrefilling(true);
    try {
      const p = await get('/inventory/closing-stock/prefill', { asOn: form.asOn });
      setBasis(p.basis);
      set({
        castingRatePerKg: String(p.castingRatePerKg),
        rmLines: p.rmLines.map((l) => ({ materialId: l.materialId, name: l.name, openingQty: fromServer(l.openingQty), inwardQty: fromServer(l.inwardQty), usedQty: fromServer(l.usedQty), physicalQty: '', rate: fromServer(l.rate), remarks: l.remarks || '' })),
        castingLines: p.castingLines.map((l) => ({ itemId: l.itemId, name: l.name, customer: l.customer || '', qty: fromServer(l.qty), unitWeight: fromServer(l.unitWeight), remarks: '' })),
      });
    } catch (e) {
      setBasis({ note: errorMessage(e), error: true });
    } finally { setPrefilling(false); }
  };

  if (!isNew && doc.error) return <ErrorState error={doc.error} />;
  if (!form) return <LoadingBlock />;

  const rmTotal = form.rmLines.reduce((a, l) => a + (rmCalc(l).amount || 0), 0);
  const castW = form.castingLines.reduce((a, l) => a + (castCalc(l, form.castingRatePerKg).weight || 0), 0);
  const castQty = form.castingLines.reduce((a, l) => a + (toN(l.qty) || 0), 0);
  const castV = castW * (toN(form.castingRatePerKg) || 0);
  const d = doc.data;

  return (
    <div className="space-y-4">
      <datalist id="cs-materials">{(masters.data?.materials || []).map((m) => <option key={m.id} value={m.name} />)}</datalist>
      <datalist id="cs-items">{(masters.data?.items || []).map((m) => <option key={m.id} value={m.name}>{m.customer}</option>)}</datalist>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => nav(isNew ? '..' : '..')}>All closing stocks</Button>
        <div className="mr-auto text-sm text-slate-500">
          {d ? <>{d.closingNo} · <StateBadge status={d.status} />{dirty && <span className="ml-2 text-amber-600">Unsaved changes</span>}</> : 'New closing stock'}
        </div>
        {!isNew && <Button variant="secondary" size="sm" icon={Download} onClick={() => download(`/inventory/closing-stock/${id}/export`).catch(() => {})}>Excel</Button>}
        {!locked && !isNew && <Button variant="danger-ghost" size="sm" icon={Trash2} onClick={() => setConfirm('delete')}>Delete draft</Button>}
        {!locked && <Button variant="primary" size="sm" icon={Save} loading={save.isPending} disabled={!dirty && !isNew} onClick={() => save.mutate()}>Save</Button>}
        {!isNew && d?.status !== 'FINAL' && canFinal && <Button variant="secondary" size="sm" icon={Lock} disabled={dirty} onClick={() => setConfirm('final')}>Finalise</Button>}
        {d?.status === 'FINAL' && canFinal && <Button variant="secondary" size="sm" icon={LockOpen} onClick={() => setConfirm('reopen')}>Reopen</Button>}
      </div>

      <Card>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Closing stock as on" required><Input type="date" value={form.asOn} disabled={locked} onChange={(e) => set({ asOn: e.target.value })} /></Field>
          <Field label="Casting rate (₹ per kg)" required><Input inputMode="decimal" value={form.castingRatePerKg} disabled={locked} onChange={(e) => set({ castingRatePerKg: e.target.value })} /></Field>
          <Field label="Remarks" className="sm:col-span-2"><Input value={form.remarks} disabled={locked} onChange={(e) => set({ remarks: e.target.value })} placeholder="e.g. Month-end count by stores" /></Field>
        </div>
        {!locked && (
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
            <Button variant="secondary" size="sm" icon={Wand2} loading={prefilling} onClick={prefill}>Fill from ERP</Button>
            <span className={basis?.error ? 'text-rose-600' : 'text-slate-500'}>{basis ? basis.note : 'Suggests opening, inward, used, rates and casting stock for the date. Replaces the rows below; physical stock is left for you to enter.'}</span>
          </div>
        )}
      </Card>

      <Grid cols={4}>
        <StatCard label="Total RM stock" value={inr(rmTotal, 2)} sub={`${form.rmLines.filter((l) => l.name.trim()).length} materials`} />
        <StatCard label="Casting stock weight" value={num(castW, 2)} unit="kg" sub={`${num(castQty, 0)} pcs`} />
        <StatCard label="Total casting stock" value={inr(castV, 2)} sub={`@ ₹${form.castingRatePerKg || 0}/kg`} />
        <StatCard label="Total amount" value={inr(rmTotal + castV, 2)} sub="RM + castings" accent />
      </Grid>

      {/* ── RM ── */}
      <Card noPad title="Raw material" subtitle="Stock = opening + inward − used · Diff = stock − physical · Amount = physical × rate"
        actions={!locked && <Button size="sm" variant="secondary" icon={Plus} onClick={() => set({ rmLines: [...form.rmLines, blankRm()] })}>Add row</Button>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-[13px]">
            <thead>
              <tr className="table-head">
                <th className="w-8 px-2 py-2">#</th><th className="px-2 text-left">Item</th>
                <th className="px-2 text-right">Opening stock</th><th className="px-2 text-right">Inward</th><th className="px-2 text-right">Used</th>
                <th className="px-2 text-right">Stock</th><th className="px-2 text-right">Physical stock</th><th className="px-2 text-right">Diff</th>
                <th className="px-2 text-right">Rate (₹)</th><th className="px-2 text-right">Amount (₹)</th><th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {form.rmLines.map((l, i) => {
                const c = rmCalc(l);
                return (
                  <tr key={i} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="px-2 text-xs text-slate-400">{i + 1}</td>
                    <td className="px-1 py-1">
                      <CellText list="cs-materials" value={l.name} disabled={locked} onChange={(v) => linkRm(i, v)} placeholder="Material" />
                      {l.name && !l.materialId && <div className="px-1 text-[11px] text-amber-600">Not linked to a material master</div>}
                    </td>
                    <CellNum value={l.openingQty} disabled={locked} onChange={(v) => setRm(i, { openingQty: v })} />
                    <CellNum value={l.inwardQty} disabled={locked} onChange={(v) => setRm(i, { inwardQty: v })} />
                    <CellNum value={l.usedQty} disabled={locked} onChange={(v) => setRm(i, { usedQty: v })} />
                    <td className={`tabular px-2 text-right ${c.book < 0 ? 'text-rose-600' : 'text-slate-600 dark:text-slate-300'}`}>{c.book === null ? '—' : num(c.book, 2)}</td>
                    <CellNum value={l.physicalQty} disabled={locked} onChange={(v) => setRm(i, { physicalQty: v })} strong />
                    <td className={`tabular px-2 text-right ${c.diff === null ? 'text-slate-300' : c.diff > 0 ? 'text-rose-600' : c.diff < 0 ? 'text-emerald-600' : ''}`}>{c.diff === null ? '—' : num(c.diff, 2)}</td>
                    <CellNum value={l.rate} disabled={locked} onChange={(v) => setRm(i, { rate: v })} />
                    <td className="tabular px-2 text-right font-medium">{c.amount === null ? '—' : inr(c.amount, 2)}</td>
                    <td>{!locked && <RowDelete onClick={() => set({ rmLines: form.rmLines.filter((_, k) => k !== i) })} />}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-semibold dark:bg-slate-800/50">
                <td colSpan={9} className="px-2 py-2 text-right">TOTAL</td>
                <td className="tabular px-2 text-right">{inr(rmTotal, 2)}</td><td />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      {/* ── CASTING ── */}
      <Card noPad title="Casting stock" subtitle={`Total weight = qty × unit weight · Value = total weight × ₹${form.castingRatePerKg || 0}/kg`}
        actions={!locked && <Button size="sm" variant="secondary" icon={Plus} onClick={() => set({ castingLines: [...form.castingLines, blankCast()] })}>Add row</Button>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="table-head">
                <th className="w-10 px-2 py-2">S.No</th><th className="px-2 text-left">Item</th><th className="px-2 text-left">Customer</th>
                <th className="px-2 text-right">Qty (nos)</th><th className="px-2 text-right">Unit wt (kg)</th><th className="px-2 text-right">Total wt (kg)</th>
                <th className="px-2 text-right">Value (₹)</th><th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {form.castingLines.map((l, i) => {
                const c = castCalc(l, form.castingRatePerKg);
                return (
                  <tr key={i} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="px-2 text-xs text-slate-400">{i + 1}</td>
                    <td className="px-1 py-1">
                      <CellText list="cs-items" value={l.name} disabled={locked} onChange={(v) => linkCast(i, v)} placeholder="Item" />
                      {l.name && !l.itemId && <div className="px-1 text-[11px] text-amber-600">Not linked to an item master</div>}
                    </td>
                    <td className="px-1 py-1"><CellText value={l.customer} disabled={locked} onChange={(v) => setCast(i, { customer: v })} placeholder="Customer" /></td>
                    <CellNum value={l.qty} disabled={locked} onChange={(v) => setCast(i, { qty: v })} strong />
                    <CellNum value={l.unitWeight} disabled={locked} onChange={(v) => setCast(i, { unitWeight: v })} />
                    <td className="tabular px-2 text-right">{c.weight === null ? '—' : num(c.weight, 2)}</td>
                    <td className="tabular px-2 text-right font-medium">{c.amount === null ? '—' : inr(c.amount, 2)}</td>
                    <td>{!locked && <RowDelete onClick={() => set({ castingLines: form.castingLines.filter((_, k) => k !== i) })} />}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-semibold dark:bg-slate-800/50">
                <td colSpan={3} className="px-2 py-2 text-right">TOTAL</td>
                <td className="tabular px-2 text-right">{num(castQty, 0)}</td><td />
                <td className="tabular px-2 text-right">{num(castW, 2)} kg</td>
                <td className="tabular px-2 text-right">{inr(castV, 2)}</td><td />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <Modal open={confirm === 'final'} onClose={() => setConfirm(null)} size="sm" title="Finalise closing stock?"
        footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button><Button variant="primary" loading={finalize.isPending} onClick={() => finalize.mutate()}>Finalise</Button></>}>
        <p className="text-sm text-slate-600 dark:text-slate-300">The statement will be locked. It can be reopened later unless its counts are posted to the stock ledger.</p>
        <Checkbox className="mt-3" checked={postVer} onChange={(e) => setPostVer(e.target.checked)}
          label="Also post the RM physical stock to the inventory ledger (approved physical verification — book stock becomes the physical count on this date)" />
      </Modal>
      <ConfirmDialog open={confirm === 'reopen'} onClose={() => setConfirm(null)} requireReason title="Reopen closing stock?" confirmLabel="Reopen" loading={reopen.isPending} onConfirm={(reason) => reopen.mutate(reason)} />
      <ConfirmDialog open={confirm === 'delete'} onClose={() => setConfirm(null)} danger title="Delete this draft?" message="The draft closing stock and all its rows will be removed." confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate()} />
    </div>
  );
}

function CellNum({ value, onChange, disabled, strong }) {
  return (
    <td className="px-1 py-1">
      <input className={`input h-8 min-w-[84px] text-right tabular ${strong ? 'font-semibold' : ''}`} inputMode="decimal" value={value} disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.\-]/g, ''))} />
    </td>
  );
}
function CellText({ value, onChange, disabled, list, placeholder }) {
  return <input className="input h-8 min-w-[170px]" list={list} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}
function RowDelete({ onClick }) {
  return <button type="button" onClick={onClick} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950" title="Remove row"><Trash2 className="size-4" /></button>;
}
