import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, ArrowDown, ArrowUp, Boxes, ClipboardCheck, Clock, Factory, Gauge, IndianRupee, LayoutDashboard, PackageCheck, ScrollText, ShoppingCart, SlidersHorizontal, TrendingUp, Truck, Users, Wallet } from 'lucide-react';
import { usePrefs } from '../../context/PrefsContext';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Switch } from '../../components/ui/Switch';
import { BarList, Donut } from '../../components/charts/Charts';
import { inr } from '../../utils/format';
import { get } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Card, StatCard } from '../../components/ui/Card';
import { PageHeader, Grid } from '../../components/ui/Layout';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { ErrorState, LoadingBlock, EmptyState } from '../../components/ui/Feedback';
import { StatusBadge, SeverityBadge, Progress } from '../../components/ui/Badge';
import { TrendChart } from '../../components/charts/Charts';
import { DataTable } from '../../components/data/DataTable';
import { compact, num, kg, pct, ago, date, titleCase } from '../../utils/format';
import { ProductionDashboard } from '../production/Production';
import { QualityDashboard } from '../quality/Quality';
import { DispatchDashboard } from '../dispatch/Dispatch';
import { PurchaseDashboard } from '../purchase/Purchase';
import { InventoryDashboard } from '../inventory/Inventory';

const toneDot = { good: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-rose-500', neutral: 'bg-slate-300' };
const deptLink = { production: '/production', quality: '/quality', dispatch: '/dispatch', purchase: '/purchase', store: '/store', po: '/purchase-orders' };

export default function Overview() {
  const { can, user } = useAuth();
  if (!can('analytics.view')) return <DepartmentHome user={user} can={can} />;
  return <ManagementDashboard />;
}

function ManagementDashboard() {
  const { range, setRange, params } = useDateRange('thisMonth');
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['dashboard', 'management', params], queryFn: () => get('/analytics/management', params) });
  const d = q.data;
  const k = d?.kpis;
  const { can } = useAuth();
  const { prefs, setPrefs } = usePrefs();
  const [customise, setCustomise] = useState(false);
  const available = { kpis: true, finance: can('finance.view'), trend: true, actions: true, overdue: true };
  const order = [...(prefs.dashboardOrder || []).filter((x) => WIDGETS.some((w) => w.id === x)), ...WIDGETS.map((w) => w.id).filter((x) => !(prefs.dashboardOrder || []).includes(x))];
  const hidden = prefs.dashboardHidden || [];
  const blocks = {
    kpis: () => (
          <Grid cols={4}>
            <StatCard loading={!k} label="Production" value={k && num(k.productionWeight.value, 0)} unit="kg" change={k?.productionWeight.changePct} icon={Factory} sub={k && `${num(k.productionQty.value, 0)} castings`} onClick={() => navigate('/production')} accent />
            <StatCard loading={!k} label={k?.targetProgress ? `Monthly target · ${k.targetProgress.label}` : 'Monthly target'} value={k?.targetAchievementPct !== null && k?.targetAchievementPct !== undefined ? pct(k.targetAchievementPct) : '—'} icon={Gauge}
              sub={k?.targetWeight ? `${num(k.targetProgress.actual, 0)} of ${num(k.targetWeight, 0)} kg · ${pct(k.targetProgress.expectedPct, 0)} of month gone` : 'Set it in Production → Targets'}
              tone={k?.targetAchievementPct !== null && k?.targetProgress && k.targetAchievementPct < k.targetProgress.expectedPct * 0.9 ? 'warning' : undefined} />
            <StatCard loading={!k} label="Dispatched" value={k && num(k.dispatchWeight.value, 0)} unit="kg" change={k?.dispatchWeight.changePct} icon={Truck} sub={k && `${k.dispatchBatches.value} batches · on-time ${pct(k.onTimePct.value)}`} onClick={() => navigate('/dispatch')} />
            <StatCard loading={!k} label="Pending dispatch" value={k && num(k.pendingDispatchQty, 0)} unit="pcs" icon={PackageCheck} sub={k && kg(k.pendingDispatchWeight, 0)} goodWhen="down" onClick={() => navigate('/purchase-orders')} />
            <StatCard loading={!k} label="Open POs" value={k?.openPOs} icon={ScrollText} sub={k && `${k.overduePOs} overdue · ${k.overdueLines} lines`} tone={k?.overduePOs ? 'warning' : undefined} onClick={() => navigate('/purchase-orders')} />
            <StatCard loading={!k} label="Inventory value" value={k && compact(k.inventoryValue, '₹')} icon={Boxes} sub={k && `${k.lowStockMaterials} low · ${k.moderateStockMaterials} moderate`} tone={k?.lowStockMaterials ? 'danger' : undefined} onClick={() => navigate('/inventory')} />
            <StatCard loading={!k} label="Purchase value" value={k && compact(k.purchaseValue.value, '₹')} change={k?.purchaseValue.changePct} goodWhen="neutral" icon={ShoppingCart} sub="incl. GST, recorded inward" onClick={() => navigate('/purchase')} />
            <StatCard loading={!k} label="Rejection" value={k && pct(k.rejectionPct.value, 2)} change={k?.rejectionPct.changePct} goodWhen="down" icon={ClipboardCheck} sub={k && `${kg(k.rejectedWeight.value, 0)} rejected`} onClick={() => navigate('/quality')} />
          </Grid>

    ),
    finance: () => <FinanceBlock params={params} />,
    trend: () => (
          <div className="grid gap-5 xl:grid-cols-3">
            <Card className="xl:col-span-2" title="Production vs dispatch" subtitle="Weight (kg) per period">
              {!d ? <LoadingBlock rows={4} /> : (
                <TrendChart data={d.trend} granularity={d.granularity} unit="kg" dp={0}
                  series={[{ key: 'production', name: 'Produced (good castings)', type: 'area' }, { key: 'dispatch', name: 'Dispatched', type: 'line' }]} />
              )}
            </Card>
            <Card title="Departments" subtitle="Status for the selected period" noPad>
              {!d ? <LoadingBlock rows={6} /> : (
                <ul className="divide-soft">
                  {d.departments.map((dep) => (
                    <li key={dep.key}>
                      <Link to={deptLink[dep.key]} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <span className={clsx('size-2.5 rounded-full', toneDot[dep.status])} title={dep.status} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{dep.name}</div>
                          <div className="truncate text-xs text-slate-500">{dep.detail}</div>
                        </div>
                        <div className="tabular text-right text-[13px] font-semibold text-slate-900 dark:text-white">{dep.metric}</div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

    ),
    actions: () => (
          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="Pending actions" icon={Clock} noPad>
              {!d ? <LoadingBlock rows={5} /> : (
                <ul className="divide-soft text-[13px]">
                  {[
                    ['POs awaiting closure', d.pendingActions.posAwaitingClosure, '/purchase-orders?status=FULLY_DISPATCHED'],
                    ['Stock verifications to approve', d.pendingActions.stockVerifications, '/inventory/verification'],
                    ['Stock adjustments to approve', d.pendingActions.stockAdjustments, '/inventory/adjustments'],
                    ['Production entries to approve', d.pendingActions.productionApprovals, '/production/entries'],
                    ['PO quantity adjustments', d.pendingActions.poAdjustments, '/purchase-orders'],
                    ['Purchase requests submitted', d.pendingActions.purchaseRequests, '/purchase/requests'],
                    ['Draft purchase orders', d.pendingActions.draftPurchaseOrders, '/purchase/orders'],
                  ].map(([label, n, to]) => (
                    <li key={label}><Link to={to} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40"><span className="text-slate-600 dark:text-slate-300">{label}</span><span className={clsx('tabular min-w-7 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold', n ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800')}>{n}</span></Link></li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Stock needing attention" icon={AlertTriangle} noPad actions={<Link to="/inventory" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-300">All stock</Link>}>
              {!d ? <LoadingBlock rows={5} /> : d.lowStock.length === 0 ? <EmptyState title="All materials above minimum" className="py-8" /> : (
                <ul className="divide-soft">
                  {d.lowStock.map((m) => (
                    <li key={m.id} className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2"><Link to={`/inventory/materials/${m.id}`} className="truncate text-[13px] font-medium text-slate-800 hover:underline dark:text-slate-100">{m.name}</Link><StatusBadge status={m.status} /></div>
                      <div className="mt-1 flex items-center gap-2">
                        <Progress value={Math.max(0, m.bookQty)} max={m.moderateLevel || m.minStock || 1} tone={m.status === 'MODERATE' ? 'warning' : 'danger'} />
                        <span className="tabular shrink-0 text-[11px] text-slate-500">{num(m.bookQty, 1)} / {num(m.minStock, 0)} {m.uom}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Recent activity" noPad>
              {!d ? <LoadingBlock rows={5} /> : (
                <ul className="divide-soft max-h-80 overflow-y-auto">
                  {d.recentActivity.map((a) => (
                    <li key={a.id} className="px-4 py-2.5 text-[13px]">
                      <span className="font-medium text-slate-800 dark:text-slate-100">{a.user}</span>{' '}
                      <span className="text-slate-500">{titleCase(a.action)} · {a.entity}{a.entityId ? ` #${a.entityId}` : ''}</span>
                      <div className="text-[11px] text-slate-400">{a.module} · {ago(a.at)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

    ),
    overdue: () => (
          <Card title="Most overdue PO lines" noPad actions={<Link to="/purchase-orders?overdue=true" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-300">View all</Link>}>
            <DataTable searchable={false} loading={!d} data={d?.overdue || []} dense onRowClick={(r) => navigate(`/purchase-orders/${r.poId}`)} emptyTitle="No overdue PO lines"
              columns={[
                { key: 'poNumber', header: 'PO number' }, { key: 'customerName', header: 'Customer' }, { key: 'itemName', header: 'Item' },
                { key: 'committedDate', header: 'Committed', cell: (r) => date(r.committedDate) },
                { key: 'pendingCustomerQty', header: 'Pending qty', align: 'right', cell: (r) => num(r.pendingCustomerQty, 0) },
                { key: 'pendingProductionQty', header: 'To produce', align: 'right', cell: (r) => num(r.pendingProductionQty, 0) },
                { key: 'overdueDays', header: 'Overdue', align: 'right', cell: (r) => <span className="font-semibold text-rose-600">{r.overdueDays} d</span> },
                { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
              ]} />
          </Card>
    ),
  };
  return (
    <>
      <PageHeader title="Plant overview" subtitle={d ? `${d.range.label} · compared with the previous ${d.range.days} days` : 'Operational condition at a glance'} icon={LayoutDashboard}
        actions={<><Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => setCustomise(true)}>Customise</Button><DateRangePicker range={range} onChange={setRange} /></>} />
      <CustomiseDashboard open={customise} onClose={() => setCustomise(false)} order={order} hidden={hidden} available={available}
        onChange={(o, h) => setPrefs({ dashboardOrder: o, dashboardHidden: h })} />
      {q.isError ? <ErrorState error={q.error} onRetry={q.refetch} /> : (
        <div className="space-y-5">
          {order.filter((id) => available[id] && !hidden.includes(id)).map((id) => <div key={id}>{blocks[id]()}</div>)}
          {d && <p className="text-[11px] text-slate-400">Inventory value excludes {d.kpis.unvaluedMaterials} material(s) without a recorded purchase rate. Active employees: {d.kpis.activeEmployees}. All values are computed from ERP transactions.</p>}
        </div>
      )}
    </>
  );
}

const WIDGETS = [
  { id: 'kpis', label: 'Key figures', desc: 'Production, target, dispatch, POs, inventory, purchase, rejection' },
  { id: 'finance', label: 'Revenue & expenditure', desc: 'Sales value, material + labour cost and margin (finance permission)' },
  { id: 'trend', label: 'Production vs dispatch', desc: 'Trend chart and department status' },
  { id: 'actions', label: 'Pending actions, stock & activity', desc: 'Approvals waiting, low stock and recent changes' },
  { id: 'overdue', label: 'Overdue PO lines', desc: 'Most overdue customer PO lines' },
];

function CustomiseDashboard({ open, onClose, order, hidden, available, onChange }) {
  const move = (i, dir) => { const o = [...order]; const j = i + dir; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; onChange(o, hidden); };
  const toggle = (id, on) => onChange(order, on ? hidden.filter((x) => x !== id) : [...hidden, id]);
  return (
    <Modal open={open} onClose={onClose} title="Customise your dashboard" subtitle="Show, hide and reorder sections. Saved on your account."
      footer={<><Button variant="ghost" onClick={() => onChange(WIDGETS.map((w) => w.id), [])}>Reset</Button><Button variant="primary" onClick={onClose}>Done</Button></>}>
      <ul className="space-y-2">
        {order.map((id, i) => {
          const w = WIDGETS.find((x) => x.id === id);
          if (!w) return null;
          return (
            <li key={id} className={clsx('flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700', !available[id] && 'opacity-50')}>
              <Switch checked={!hidden.includes(id)} disabled={!available[id]} onChange={(v) => toggle(id, v)} label={w.label} description={available[id] ? w.desc : 'Needs a permission you do not have'} className="min-w-0 flex-1" />
              <div className="flex flex-col">
                <button type="button" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="size-3.5" /></button>
                <button type="button" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="size-3.5" /></button>
              </div>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

/** Revenue vs expenditure (finance.view only). */
function FinanceBlock({ params }) {
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['dashboard', 'finance', params], queryFn: () => get('/analytics/finance', params) });
  const f = q.data;
  const c = f?.current;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-5">
      <Grid cols={4}>
        <StatCard loading={!c} label="Revenue" value={c && inr(c.revenue)} change={f?.change.revenue} icon={TrendingUp} sub={c && `${c.bills} bills · ${num(c.dispatchKg, 0)} kg · ₹${num(c.revenuePerKg, 1)}/kg`} onClick={() => navigate('/dispatch')} accent />
        <StatCard loading={!c} label="Expenditure" value={c && inr(c.expenditure)} change={f?.change.expenditure} goodWhen="down" icon={Wallet} sub={c && `Material ${compact(c.material, '₹')} · Labour ${compact(c.labour, '₹')}${c.labourEstimate ? ' (est.)' : ''}`} />
        <StatCard loading={!c} label="Margin (before overheads)" value={c && inr(c.margin)} change={f?.change.margin} icon={IndianRupee} sub={c?.marginPct !== null && c ? `${pct(c.marginPct)} of revenue` : ''} tone={c && c.margin < 0 ? 'danger' : undefined} />
        <StatCard loading={!c} label="GST paid on purchases" value={c && inr(c.gstPaid)} goodWhen="neutral" icon={ShoppingCart} sub="input credit — not counted as expense" />
      </Grid>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Revenue vs expenditure" subtitle="₹ per month — last 12 months">
          {!f ? <LoadingBlock rows={4} /> : <TrendChart data={f.trend} granularity="month" unit="₹" dp={0}
            series={[{ key: 'revenue', name: 'Revenue', type: 'bar' }, { key: 'expenditure', name: 'Expenditure', type: 'bar' }, { key: 'margin', name: 'Margin', type: 'line' }]} />}
        </Card>
        <Card title="Where the money goes" subtitle="Expenditure split">{!f ? <LoadingBlock /> : <Donut data={f.split} nameKey="name" valueKey="value" unit="₹" dp={0} />}</Card>
        <Card title="Revenue by customer" subtitle="₹">{!f ? <LoadingBlock /> : <BarList data={f.byCustomer} labelKey="label" idKey="id" valueKey="value" unit="₹" dp={0} max={8} />}</Card>
        <Card title="Material spend by item" subtitle="₹ taxable">{!f ? <LoadingBlock /> : <BarList data={f.byMaterial} labelKey="label" idKey="id" valueKey="value" unit="₹" dp={0} max={8} />}</Card>
        <Card title="How it is calculated">{!f ? <LoadingBlock /> : <ul className="list-disc space-y-1.5 pl-4 text-xs text-slate-600 dark:text-slate-300">{f.notes.map((n) => <li key={n}>{n}</li>)}</ul>}</Card>
      </div>
    </div>
  );
}

function DepartmentHome({ user, can }) {
  const alerts = useQuery({ queryKey: ['alerts', 'home'], queryFn: () => get('/alerts', { pageSize: 8 }), enabled: can('alerts.view') });
  let Dash = null;
  if (can('production.view') && user.department?.code === 'PROD') Dash = ProductionDashboard;
  else if (can('quality.view') && user.department?.code === 'QA') Dash = QualityDashboard;
  else if (can('dispatch.view') && user.department?.code === 'DISP') Dash = DispatchDashboard;
  else if (can('purchase.view') && user.department?.code === 'PUR') Dash = PurchaseDashboard;
  else if (can('inventory.view') && user.department?.code === 'STORE') Dash = InventoryDashboard;
  return (
    <>
      <PageHeader title={`Welcome, ${user.fullName.split(' ')[0]}`} subtitle={`${user.department?.name || ''} workspace · ${user.role.name}`} icon={LayoutDashboard} />
      {can('alerts.view') && alerts.data?.data?.length > 0 && (
        <Card title="Open alerts for your department" className="mb-5" noPad>
          <ul className="divide-soft">
            {alerts.data.data.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-2.5"><SeverityBadge severity={a.severity} /><Link to={a.link || '/notifications'} className="min-w-0 flex-1 truncate text-[13px] text-slate-700 hover:underline dark:text-slate-200">{a.title}</Link><span className="text-[11px] text-slate-400">{ago(a.lastSeenAt)}</span></li>
            ))}
          </ul>
        </Card>
      )}
      {Dash ? <Dash /> : <EmptyState icon={Users} title="Use the sidebar to open your workspace" message="Your dashboard appears here when your department has one." />}
    </>
  );
}
