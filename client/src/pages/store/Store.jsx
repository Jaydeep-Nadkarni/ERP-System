import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownToLine, Flame, PackageMinus, Plus, Undo2, Warehouse, ClipboardPlus } from 'lucide-react';
import { get, post, patch } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, usePagedList } from '../../hooks/useApi';
import { PageHeader, NavTabs, Segmented } from '../../components/ui/Layout';
import { Card } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, ReadValue, Select, Textarea } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { LoadingBlock } from '../../components/ui/Feedback';
import { num, inr, date, todayIso, qty as fq } from '../../utils/format';

export default function Store() {
  return (
    <>
      <PageHeader title="Store" subtitle="Every inward and consumption entry updates the stock ledger immediately" icon={Warehouse} />
      <NavTabs items={[
        { to: 'inward', label: 'Material inward', icon: ArrowDownToLine }, { to: 'consumption', label: 'Consumption (heat-wise)', icon: Flame },
        { to: 'issue', label: 'Issue consumables', icon: PackageMinus }, { to: 'opening', label: 'Opening balance', icon: ClipboardPlus },
      ]} />
      <Routes>
        <Route index element={<Navigate to="inward" replace />} />
        <Route path="inward" element={<InwardPage />} />
        <Route path="consumption" element={<ConsumptionPage />} />
        <Route path="issue" element={<IssuePage />} />
        <Route path="opening" element={<OpeningPage />} />
      </Routes>
    </>
  );
}

/** Auto-filled material context (unit, min stock, book stock, last price). */
export function MaterialContext({ materialId }) {
  const q = useQuery({ queryKey: ['lookup', 'material', materialId], queryFn: () => get(`/lookups/materials/${materialId}`), enabled: !!materialId });
  if (!materialId) return null;
  if (q.isLoading) return <LoadingBlock rows={1} />;
  const m = q.data;
  if (!m) return null;
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl border border-dashed border-brand-200 bg-brand-50/40 p-3 sm:grid-cols-4 dark:border-brand-900 dark:bg-brand-950/20">
      <ReadValue label="Unit" value={m.uom} />
      <ReadValue label="Book stock" value={<span className="flex items-center gap-2">{fq(m.bookQty, m.uom, 2)} <StatusBadge status={m.status} /></span>} mono />
      <ReadValue label="Minimum stock" value={fq(m.minStock, m.uom, 0)} mono />
      <ReadValue label="Last recorded rate" value={m.lastRate ? `${inr(m.lastRate, 2)} · ${date(m.lastPriceDate)}` : '—'} mono />
    </div>
  );
}

const emptyInward = () => ({ inwardDate: todayIso(), billNo: '', billDate: '', vendorId: null, materialId: null, qty: '', priceMode: 'RATE', price: '', gstPct: '', freight: '', otherCharges: '', purchaseOrderLineId: '', paymentStatus: 'UNPAID', qcStatus: 'PENDING', vehicleNo: '', remarks: '' });

function InwardForm({ open, onClose }) {
  const [f, setF] = useState(emptyInward);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const mat = useQuery({ queryKey: ['lookup', 'material', f.materialId], queryFn: () => get(`/lookups/materials/${f.materialId}`), enabled: !!f.materialId });
  const vendor = useQuery({ queryKey: ['lookup', 'vendor', f.vendorId, f.materialId], queryFn: () => get(`/lookups/vendors/${f.vendorId}`, { materialId: f.materialId || undefined }), enabled: !!f.vendorId });
  const save = useMut((b) => post('/inventory/inward', b), {
    success: (r) => `Inward ${r.inwardNo} recorded — stock updated${r.totalAmount ? ` · total ${inr(r.totalAmount, 2)}` : ''}`,
    invalidate: [['inventory'], ['lookup']], onSuccess: () => { setF(emptyInward()); onClose(); },
  });
  const submit = () => save.mutate({
    inwardDate: f.inwardDate, billNo: f.billNo, billDate: f.billDate, vendorId: f.vendorId, materialId: f.materialId, qty: f.qty,
    ...(f.price !== '' ? (f.priceMode === 'RATE' ? { unitRate: f.price } : { amount: f.price }) : {}),
    gstPct: f.gstPct, freight: f.freight, otherCharges: f.otherCharges, purchaseOrderLineId: f.purchaseOrderLineId || null,
    paymentStatus: f.paymentStatus, qcStatus: f.qcStatus, vehicleNo: f.vehicleNo, remarks: f.remarks,
  });
  const openLines = vendor.data?.openOrderLines?.filter((l) => !f.materialId || true) || [];
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Record material inward" subtitle="Bill-wise receipt. Stock, price history and purchase order status update automatically."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.materialId || !f.qty} onClick={submit}>Save inward</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Inward date" required><Input type="date" value={f.inwardDate} max={todayIso()} onChange={set('inwardDate')} /></Field>
          <Field label="Bill / invoice no."><Input value={f.billNo} onChange={set('billNo')} /></Field>
          <Field label="Bill date"><Input type="date" value={f.billDate} onChange={set('billDate')} /></Field>
          <Field label="Vendor" className="sm:col-span-2"><SearchSelect source="vendors" value={f.vendorId} onChange={(v) => setF({ ...f, vendorId: v, purchaseOrderLineId: '' })} placeholder="Select vendor" /></Field>
          <Field label="Vehicle no."><Input value={f.vehicleNo} onChange={set('vehicleNo')} /></Field>
          <Field label="Material" required className="sm:col-span-2"><SearchSelect source="materials" value={f.materialId} onChange={(v) => setF({ ...f, materialId: v, purchaseOrderLineId: '', gstPct: '' })} placeholder="Select material" /></Field>
          <Field label={`Quantity${mat.data ? ` (${mat.data.uom})` : ''}`} required><Input inputMode="decimal" value={f.qty} onChange={set('qty')} suffix={mat.data?.uom} /></Field>
        </div>
        <MaterialContext materialId={f.materialId} />
        {vendor.data && (
          <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-600 dark:text-slate-300">
              <span><b>Vendor:</b> {vendor.data.name}</span>{vendor.data.gstin && <span>GSTIN {vendor.data.gstin}</span>}{vendor.data.paymentTermsDays && <span>{vendor.data.paymentTermsDays} days credit</span>}{vendor.data.phone && <span>{vendor.data.phone}</span>}
            </div>
            {openLines.length > 0 && (
              <Field label="Against purchase order (optional)" className="mt-2">
                <Select value={f.purchaseOrderLineId} onChange={(e) => { const l = openLines.find((x) => String(x.id) === e.target.value); setF({ ...f, purchaseOrderLineId: e.target.value, ...(l && !f.price ? { price: String(l.unitRate), priceMode: 'RATE' } : {}) }); }}
                  placeholder="Not linked to a PO" options={openLines.filter((l) => !f.materialId || true).map((l) => ({ value: l.id, label: `${l.poNo} · pending ${num(l.pendingQty, 2)} @ ₹${num(l.unitRate, 2)}` }))} />
              </Field>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Price entered as" className="sm:col-span-2"><Segmented value={f.priceMode} onChange={(v) => setF({ ...f, priceMode: v })} options={[{ value: 'RATE', label: 'Rate per unit' }, { value: 'AMOUNT', label: 'Line amount' }]} /></Field>
          <Field label={f.priceMode === 'RATE' ? 'Rate excl. GST (₹)' : 'Amount excl. GST (₹)'}><Input inputMode="decimal" value={f.price} onChange={set('price')} /></Field>
          <Field label="GST %" hint={mat.data ? `Default ${num(mat.data.gstPct, 2)}%` : undefined}><Input inputMode="decimal" value={f.gstPct} onChange={set('gstPct')} placeholder={mat.data ? String(mat.data.gstPct) : ''} /></Field>
          <Field label="Freight (₹)"><Input inputMode="decimal" value={f.freight} onChange={set('freight')} /></Field>
          <Field label="Other charges (₹)"><Input inputMode="decimal" value={f.otherCharges} onChange={set('otherCharges')} /></Field>
          <Field label="QC status"><Select value={f.qcStatus} onChange={set('qcStatus')} options={['PENDING', 'ACCEPTED', 'PARTIAL', 'REJECTED']} /></Field>
          <Field label="Payment"><Select value={f.paymentStatus} onChange={set('paymentStatus')} options={['UNPAID', 'PARTIAL', 'PAID']} /></Field>
        </div>
        <Field label="Remarks"><Textarea rows={2} value={f.remarks} onChange={set('remarks')} /></Field>
        <p className="text-xs text-slate-500">Taxable amount, GST, total and landed cost are calculated by the server and shown in the list after saving. Leave the price empty for returns (e.g. RR) — stock still updates.</p>
      </div>
    </Modal>
  );
}

function InwardPage() {
  const canCreate = useCan('inventory.inward.create');
  const canReverse = useCan('inventory.reverse');
  const [open, setOpen] = useState(false);
  const [rev, setRev] = useState(null);
  const [edit, setEdit] = useState(null);
  const list = usePagedList(['inventory', 'inward'], '/inventory/inward', { pageSize: 50 });
  const reverse = useMut(({ id, reason }) => post('/inventory/reverse', { refType: 'MaterialInward', refId: id, reason }), { success: 'Inward reversed — stock and price history corrected', invalidate: [['inventory']], onSuccess: () => setRev(null) });
  const status = useMut(({ id, ...b }) => patch(`/inventory/inward/${id}/status`, b), { success: 'Updated', invalidate: [['inventory', 'inward']], onSuccess: () => setEdit(null) });
  return (
    <Card noPad title="Material inward register" subtitle="RM INWARD" actions={canCreate && <Button variant="primary" size="sm" icon={Plus} onClick={() => setOpen(true)}>New inward</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile}
        rowClassName={(r) => (r.status === 'REVERSED' ? 'opacity-50 line-through decoration-slate-300' : '')}
        columns={[
          { key: 'inwardNo', header: 'GRN' }, { key: 'inwardDate', header: 'Date', cell: (r) => date(r.inwardDate) }, { key: 'billNo', header: 'Bill no.' },
          { key: 'vendor', header: 'Vendor', accessor: (r) => r.vendor?.name }, { key: 'material', header: 'Material', accessor: (r) => r.material.name },
          { key: 'qty', header: 'Qty', align: 'right', cell: (r) => `${num(r.qty, 3)} ${r.material.uom.code}` },
          { key: 'unitRate', header: 'Rate', align: 'right', cell: (r) => num(r.unitRate, 2) },
          { key: 'taxableAmount', header: 'Taxable', align: 'right', cell: (r) => num(r.taxableAmount, 2) },
          { key: 'gstAmount', header: 'GST', align: 'right', cell: (r) => num(r.gstAmount, 2) },
          { key: 'totalAmount', header: 'Total (₹)', align: 'right', cell: (r) => <b>{num(r.totalAmount, 2)}</b> },
          { key: 'landedUnitCost', header: 'Landed / unit', align: 'right', cell: (r) => num(r.landedUnitCost, 2), hidden: true },
          { key: 'po', header: 'PO', accessor: (r) => r.purchaseOrderLine?.order.poNo, hidden: true },
          { key: 'qcStatus', header: 'QC', cell: (r) => <StatusBadge status={r.qcStatus} /> },
          { key: 'paymentStatus', header: 'Payment', cell: (r) => <StatusBadge status={r.paymentStatus} /> },
          { key: 'remarks', header: 'Remarks', hidden: true },
          { key: 'actions', header: '', sortable: false, cell: (r) => r.status === 'ACTIVE' && (
            <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100">
              {canCreate && <Button size="xs" variant="ghost" onClick={() => setEdit(r)}>Status</Button>}
              {canReverse && <Button size="xs" variant="danger-ghost" icon={Undo2} onClick={() => setRev(r)}>Reverse</Button>}
            </div>
          ) },
        ]} />
      <InwardForm open={open} onClose={() => setOpen(false)} />
      <ConfirmDialog open={!!rev} onClose={() => setRev(null)} danger requireReason title={`Reverse ${rev?.inwardNo}?`} message="A reversal entry is posted to the ledger and the price point is deactivated. The original entry stays in the history." confirmLabel="Reverse inward" loading={reverse.isPending} onConfirm={(reason) => reverse.mutate({ id: rev.id, reason })} />
      <Modal open={!!edit} onClose={() => setEdit(null)} size="sm" title={`Update ${edit?.inwardNo}`} footer={<Button variant="primary" loading={status.isPending} onClick={() => status.mutate({ id: edit.id, qcStatus: edit.qcStatus, paymentStatus: edit.paymentStatus, qcRemarks: edit.qcRemarks })}>Save</Button>}>
        {edit && <div className="space-y-3">
          <Field label="QC status"><Select value={edit.qcStatus} onChange={(e) => setEdit({ ...edit, qcStatus: e.target.value })} options={['PENDING', 'ACCEPTED', 'PARTIAL', 'REJECTED']} /></Field>
          <Field label="QC remarks"><Input value={edit.qcRemarks || ''} onChange={(e) => setEdit({ ...edit, qcRemarks: e.target.value })} /></Field>
          <Field label="Payment status"><Select value={edit.paymentStatus} onChange={(e) => setEdit({ ...edit, paymentStatus: e.target.value })} options={['UNPAID', 'PARTIAL', 'PAID']} /></Field>
        </div>}
      </Modal>
    </Card>
  );
}

const CHARGE_CATEGORIES = ['RAW_MATERIAL', 'RETURNS', 'ADDITIVE', 'CONSUMABLE'];

function HeatForm({ open, onClose }) {
  const [d, setD] = useState(todayIso());
  const [heatNo, setHeatNo] = useState('');
  const [qtys, setQtys] = useState({});
  const stock = useQuery({ queryKey: ['inventory', 'stock', {}], queryFn: () => get('/inventory/stock'), enabled: open });
  const mats = (stock.data?.rows || []).filter((m) => CHARGE_CATEGORIES.includes(m.category));
  const lines = Object.entries(qtys).filter(([, v]) => v !== '' && Number(v) > 0).map(([materialId, qty]) => ({ materialId: Number(materialId), qty }));
  const save = useMut((b) => post('/inventory/consumption/heat', b), { success: (r) => `${r.length} material line(s) consumed for heat ${heatNo}`, invalidate: [['inventory'], ['lookup']], onSuccess: () => { setQtys({}); setHeatNo(''); onClose(); } });
  const totalKg = mats.filter((m) => m.uom === 'KG').reduce((a, m) => a + (Number(qtys[m.id]) || 0), 0);
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Charge mix for a heat" subtitle="One line per material, exactly like the RM USED sheet. A new heat number is created automatically."
      footer={<><span className="mr-auto text-xs text-slate-500">Metallic charge: <b className="tabular">{num(totalKg, 1)} kg</b></span><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!heatNo || !lines.length} onClick={() => save.mutate({ consumptionDate: d, heatNo, lines })}>Save consumption</Button></>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Date" required><Input type="date" value={d} max={todayIso()} onChange={(e) => setD(e.target.value)} /></Field>
        <Field label="Heat number" required hint="Existing or new"><Input value={heatNo} onChange={(e) => setHeatNo(e.target.value.toUpperCase())} placeholder="e.g. H261128-1" /></Field>
      </div>
      {stock.isLoading ? <LoadingBlock /> : (
        <table className="w-full text-[13px]">
          <thead><tr className="table-head"><th className="px-2 py-2">Material (ITEM)</th><th className="px-2 text-right">Book stock</th><th className="w-40 px-2 text-right">QTY</th><th className="px-2">UNITS</th></tr></thead>
          <tbody>
            {mats.map((m) => {
              const over = Number(qtys[m.id]) > m.bookQty;
              return (
                <tr key={m.id} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="px-2 py-1.5">{m.name}</td>
                  <td className="tabular px-2 text-right text-slate-500">{num(m.bookQty, 1)}</td>
                  <td className="px-2 py-1"><input className={`input h-8 text-right ${over ? 'input-invalid' : ''}`} inputMode="decimal" value={qtys[m.id] ?? ''} onChange={(e) => setQtys({ ...qtys, [m.id]: e.target.value })} title={over ? 'More than book stock — check for a missing inward entry' : undefined} /></td>
                  <td className="px-2 text-slate-500">{m.uom}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

function ConsumptionPage() {
  const canCreate = useCan('inventory.consumption.create');
  const canReverse = useCan('inventory.reverse');
  const [open, setOpen] = useState(false);
  const [rev, setRev] = useState(null);
  const list = usePagedList(['inventory', 'consumption'], '/inventory/consumption', { pageSize: 100 });
  const reverse = useMut(({ id, reason }) => post('/inventory/reverse', { refType: 'MaterialConsumption', refId: id, reason }), { success: 'Consumption reversed', invalidate: [['inventory']], onSuccess: () => setRev(null) });
  return (
    <Card noPad title="Material consumption" subtitle="RM USED — heat-wise charge mix and other consumption" actions={canCreate && <Button variant="primary" size="sm" icon={Flame} onClick={() => setOpen(true)}>Record heat charge</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} dense
        rowClassName={(r) => (r.status === 'REVERSED' ? 'opacity-50 line-through' : '')}
        columns={[
          { key: 'consumptionDate', header: 'DATE', cell: (r) => date(r.consumptionDate) }, { key: 'heat', header: 'HEAT NUMBER', accessor: (r) => r.heat?.heatNo },
          { key: 'material', header: 'ITEM', accessor: (r) => r.material.name }, { key: 'qty', header: 'QTY', align: 'right', cell: (r) => num(r.qty, 3) },
          { key: 'uom', header: 'UNITS', accessor: (r) => r.material.uom.code }, { key: 'purpose', header: 'Purpose' }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          { key: 'actions', header: '', sortable: false, cell: (r) => r.status === 'ACTIVE' && canReverse && <Button size="xs" variant="danger-ghost" className="opacity-0 group-hover:opacity-100" icon={Undo2} onClick={() => setRev(r)}>Reverse</Button> },
        ]} />
      <HeatForm open={open} onClose={() => setOpen(false)} />
      <ConfirmDialog open={!!rev} onClose={() => setRev(null)} danger requireReason title="Reverse consumption?" message={rev && `${num(rev.qty)} ${rev.material.uom.code} of ${rev.material.name} will be returned to book stock by a reversal entry.`} confirmLabel="Reverse" loading={reverse.isPending} onConfirm={(reason) => reverse.mutate({ id: rev.id, reason })} />
    </Card>
  );
}

function IssuePage() {
  const [f, setF] = useState({ consumptionDate: todayIso(), materialId: null, qty: '', purpose: '', heatNo: '', remarks: '' });
  const save = useMut((b) => post('/inventory/consumption', b), { success: 'Issue recorded — stock updated', invalidate: [['inventory'], ['lookup']], onSuccess: () => setF({ ...f, materialId: null, qty: '', remarks: '' }) });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Issue material to a department" subtitle="Moulding sand, resin, CO₂, gloves and other consumables">
        <div className="space-y-3">
          <Field label="Material" required><SearchSelect source="materials" value={f.materialId} onChange={(v) => setF({ ...f, materialId: v })} /></Field>
          <MaterialContext materialId={f.materialId} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" required><Input type="date" value={f.consumptionDate} max={todayIso()} onChange={(e) => setF({ ...f, consumptionDate: e.target.value })} /></Field>
            <Field label="Quantity" required><Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
            <Field label="Purpose / issued to"><Input value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} placeholder="Moulding, core shop…" /></Field>
            <Field label="Heat number (optional)"><Input value={f.heatNo} onChange={(e) => setF({ ...f, heatNo: e.target.value.toUpperCase() })} /></Field>
          </div>
          <Field label="Remarks"><Input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
          <div className="flex justify-end"><Button variant="primary" loading={save.isPending} disabled={!f.materialId || !f.qty} onClick={() => save.mutate({ ...f, heatNo: f.heatNo || null })}>Record issue</Button></div>
        </div>
      </Card>
    </div>
  );
}

function OpeningPage() {
  const can = useCan('inventory.adjust.approve');
  const [f, setF] = useState({ materialId: null, date: todayIso(), qty: '', unitRate: '', remarks: 'Opening physical stock' });
  const save = useMut((b) => post('/inventory/opening', b), { success: 'Opening balance posted', invalidate: [['inventory']], onSuccess: () => setF({ ...f, materialId: null, qty: '' }) });
  if (!can) return <p className="text-sm text-slate-500">Opening balances can only be posted by users who approve stock adjustments. For a full opening stock sheet use Administration → Excel import → “Opening physical stock”.</p>;
  return (
    <Card title="Opening physical stock" subtitle="Use once when starting the ERP (or import the RM STOCK sheet). Later corrections go through physical verification." className="max-w-2xl">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Material" required className="sm:col-span-2"><SearchSelect source="materials" value={f.materialId} onChange={(v) => setF({ ...f, materialId: v })} /></Field>
        <Field label="Count date" required><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Physical quantity" required><Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Rate (optional, for valuation)"><Input inputMode="decimal" value={f.unitRate} onChange={(e) => setF({ ...f, unitRate: e.target.value })} /></Field>
        <Field label="Remarks"><Input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end"><Button variant="primary" loading={save.isPending} disabled={!f.materialId || f.qty === ''} onClick={() => save.mutate(f)}>Post opening balance</Button></div>
    </Card>
  );
}
