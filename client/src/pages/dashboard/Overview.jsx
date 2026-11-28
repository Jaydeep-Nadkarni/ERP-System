import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, Boxes, ClipboardCheck, Clock, Factory, Gauge, LayoutDashboard, PackageCheck, ScrollText, ShoppingCart, Truck, Users } from 'lucide-react';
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
  return (
    <>
      <PageHeader title="Plant overview" subtitle={d ? `${d.range.label} · compared with the previous ${d.range.days} days` : 'Operational condition at a glance'} icon={LayoutDashboard}
        actions={<DateRangePicker range={range} onChange={setRange} />} />
      {q.isError ? <ErrorState error={q.error} onRetry={q.refetch} /> : (
        <div className="space-y-5">
          <Grid cols={4}>
            <StatCard loading={!k} label="Production" value={k && num(k.productionWeight.value, 0)} unit="kg" change={k?.productionWeight.changePct} icon={Factory} sub={k && `${num(k.productionQty.value, 0)} castings`} onClick={() => navigate('/production')} accent />
            <StatCard loading={!k} label="Target achievement" value={k?.targetAchievementPct !== null && k?.targetAchievementPct !== undefined ? pct(k.targetAchievementPct) : '—'} icon={Gauge} sub={k?.targetWeight ? `of ${num(k.targetWeight, 0)} kg target` : 'No target set'} tone={k?.targetAchievementPct !== null && k?.targetAchievementPct < 80 ? 'warning' : undefined} />
            <StatCard loading={!k} label="Dispatched" value={k && num(k.dispatchWeight.value, 0)} unit="kg" change={k?.dispatchWeight.changePct} icon={Truck} sub={k && `${k.dispatchBatches.value} batches · on-time ${pct(k.onTimePct.value)}`} onClick={() => navigate('/dispatch')} />
            <StatCard loading={!k} label="Pending dispatch" value={k && num(k.pendingDispatchQty, 0)} unit="pcs" icon={PackageCheck} sub={k && kg(k.pendingDispatchWeight, 0)} goodWhen="down" onClick={() => navigate('/purchase-orders')} />
            <StatCard loading={!k} label="Open POs" value={k?.openPOs} icon={ScrollText} sub={k && `${k.overduePOs} overdue · ${k.overdueLines} lines`} tone={k?.overduePOs ? 'warning' : undefined} onClick={() => navigate('/purchase-orders')} />
            <StatCard loading={!k} label="Inventory value" value={k && compact(k.inventoryValue, '₹')} icon={Boxes} sub={k && `${k.lowStockMaterials} low · ${k.moderateStockMaterials} moderate`} tone={k?.lowStockMaterials ? 'danger' : undefined} onClick={() => navigate('/inventory')} />
            <StatCard loading={!k} label="Purchase value" value={k && compact(k.purchaseValue.value, '₹')} change={k?.purchaseValue.changePct} goodWhen="neutral" icon={ShoppingCart} sub="incl. GST, recorded inward" onClick={() => navigate('/purchase')} />
            <StatCard loading={!k} label="Rejection" value={k && pct(k.rejectionPct.value, 2)} change={k?.rejectionPct.changePct} goodWhen="down" icon={ClipboardCheck} sub={k && `${kg(k.rejectedWeight.value, 0)} rejected`} onClick={() => navigate('/quality')} />
          </Grid>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card className="xl:col-span-2" title="Production vs dispatch" subtitle="Weight (kg) per period">
              {!d ? <LoadingBlock rows={4} /> : (
                <TrendChart data={d.trend} granularity={d.granularity} unit="kg" dp={0}
                  series={[{ key: 'production', name: 'Produced', type: 'area' }, { key: 'good', name: 'Good castings', type: 'line', dashed: true }, { key: 'dispatch', name: 'Dispatched', type: 'line' }]} />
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
          {d && <p className="text-[11px] text-slate-400">Inventory value excludes {d.kpis.unvaluedMaterials} material(s) without a recorded purchase rate. Active employees: {d.kpis.activeEmployees}. All values are computed from ERP transactions.</p>}
        </div>
      )}
    </>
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
