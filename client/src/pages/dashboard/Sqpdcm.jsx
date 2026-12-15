import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ClipboardCheck, Coins, Factory, HardHat, ShieldCheck, Truck, Target } from 'lucide-react';
import { get } from '../../services/api';
import { PageHeader } from '../../components/ui/Layout';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { ErrorState, LoadingBlock, MissingData } from '../../components/ui/Feedback';
import { Progress } from '../../components/ui/Badge';
import { num, pct, kg, inr, date } from '../../utils/format';
import { useCan } from '../../context/AuthContext';

const LETTER_STYLE = {
  S: 'bg-emerald-600', Q: 'bg-sky-600', P: 'bg-brand-700', D: 'bg-violet-600', C: 'bg-molten-600', M: 'bg-slate-700',
};

function Section({ letter, title, icon: Icon, children, footer }) {
  return (
    <section className="card overflow-hidden">
      <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <span className={clsx('flex size-9 items-center justify-center rounded-lg text-lg font-bold text-white', LETTER_STYLE[letter])}>{letter}</span>
        <div className="flex-1"><h2 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h2></div>
        <Icon className="size-4 text-slate-400" />
      </header>
      <div className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-3 dark:bg-slate-800">{children}</div>
      {footer && <div className="border-t border-slate-100 dark:border-slate-800">{footer}</div>}
    </section>
  );
}

function Metric({ label, value, sub, tone, missing }) {
  return (
    <div className="bg-white p-4 dark:bg-slate-900">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={clsx('tabular mt-1 text-2xl font-semibold tracking-tight', missing ? 'text-slate-300 dark:text-slate-600' : tone === 'bad' ? 'text-rose-600' : tone === 'good' ? 'text-emerald-600' : 'text-slate-900 dark:text-white')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export default function Sqpdcm() {
  const { range, setRange, params } = useDateRange('thisWeek');
  const canKpi = useCan('kpi.manage');
  const q = useQuery({ queryKey: ['analytics', 'sqpdcm', params], queryFn: () => get('/analytics/sqpdcm', params) });
  const d = q.data;
  return (
    <>
      <PageHeader title="SQPDCM dashboard" subtitle={d ? `Safety · Quality · Productivity · Delivery · Cost · Management — ${d.range.label}` : 'Daily plant review board'} icon={ShieldCheck}
        actions={<DateRangePicker range={range} onChange={setRange} />} />
      {q.isError ? <ErrorState error={q.error} onRetry={q.refetch} /> : !d ? <LoadingBlock rows={10} /> : (
        <div className="space-y-5">
          <MissingData items={d.missing} />
          <div className="grid gap-5 xl:grid-cols-2">
            <Section letter="S" title="Safety" icon={HardHat} footer={<Link to="/production/safety" className="block px-4 py-2 text-xs font-medium text-brand-700 hover:underline dark:text-brand-300">Record / view safety incidents →</Link>}>
              <Metric label="Days since last accident" value={d.safety.daysSinceLastAccident ?? '—'} missing={d.safety.daysSinceLastAccident === null} sub={d.safety.lastAccidentDate ? `Last: ${date(d.safety.lastAccidentDate)}` : d.safety.recordsExist ? 'No accident recorded' : 'No safety records yet'} tone={d.safety.daysSinceLastAccident >= 30 ? 'good' : undefined} />
              <Metric label="Incidents in period" value={d.safety.incidents + d.safety.accidents} sub={`${d.safety.accidents} accident(s)`} tone={d.safety.accidents ? 'bad' : undefined} />
              <Metric label="Near-miss reports" value={d.safety.nearMisses} sub={`${d.safety.nearMissesToday} today`} />
            </Section>
            <Section letter="Q" title="Quality" icon={ClipboardCheck} footer={
              <table className="w-full text-[12px]">
                <thead><tr className="text-left text-[10px] uppercase tracking-wide text-slate-500"><th className="px-4 py-1.5">Rank</th><th>Top rejected item</th><th className="text-right">Rej qty</th><th className="text-right">Rej wt</th><th className="pl-3">Top defect</th><th className="pr-4">Root cause</th></tr></thead>
                <tbody>
                  {d.quality.topRejectedItems.length === 0 && <tr><td colSpan={6} className="px-4 py-3 text-slate-400">No rejections in this period</td></tr>}
                  {d.quality.topRejectedItems.map((r) => (
                    <tr key={r.rank} className="border-t border-slate-100 dark:border-slate-800"><td className="px-4 py-1.5 font-semibold">{r.rank}</td><td className="max-w-48 truncate">{r.item}</td><td className="tabular text-right">{num(r.rejQty, 0)}</td><td className="tabular text-right">{kg(r.rejWeight)}</td><td className="pl-3">{r.topDefect || '—'}</td><td className="max-w-48 truncate pr-4 text-slate-500">{r.rootCause || '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            }>
              <Metric label="Rejection %" value={d.quality.rejectionPct === null ? '—' : pct(d.quality.rejectionPct, 2)} missing={d.quality.rejectionPct === null} tone={d.quality.rejectionPct > 5 ? 'bad' : d.quality.rejectionPct !== null ? 'good' : undefined} />
              <Metric label="Top defect" value={<span className="text-base">{d.quality.topDefect || '—'}</span>} />
              <Metric label="Rejected weight" value={kg(d.quality.rejectedWeight, 0)} sub={`${num(d.quality.rejectedQty, 0)} pcs`} />
            </Section>
            <Section letter="P" title="Productivity" icon={Factory} footer={d.productivity.targetWeight ? <div className="px-4 py-2.5"><Progress value={d.productivity.weightProduced} max={d.productivity.targetWeight} tone={d.productivity.achievementPct >= 95 ? 'success' : d.productivity.achievementPct >= 80 ? 'warning' : 'danger'} /></div> : null}>
              <Metric label="Total castings" value={num(d.productivity.totalCastings, 0)} />
              <Metric label="No. of heats" value={d.productivity.heats} />
              <Metric label="Weight produced" value={kg(d.productivity.weightProduced, 0)} />
              <Metric label="Target weight" value={d.productivity.targetWeight ? kg(d.productivity.targetWeight, 0) : '—'} missing={!d.productivity.targetWeight} sub={d.productivity.targetLabel ? `fixed target for ${d.productivity.targetLabel} · good kg month-to-date` : "set in Production → Targets"} />
              <Metric label="Achievement" value={d.productivity.achievementPct === null ? '—' : pct(d.productivity.achievementPct)} missing={d.productivity.achievementPct === null} tone={d.productivity.achievementPct >= 95 ? 'good' : d.productivity.achievementPct !== null && d.productivity.achievementPct < 80 ? 'bad' : undefined} />
            </Section>
            <Section letter="D" title="Delivery" icon={Truck}>
              <Metric label="Open POs" value={d.delivery.openPOs} />
              <Metric label="Dispatches completed" value={d.delivery.dispatchesCompleted} sub={d.delivery.onTimePct !== null ? `On-time ${pct(d.delivery.onTimePct)}` : undefined} />
              <Metric label="Overdue POs" value={d.delivery.overduePOs} tone={d.delivery.overduePOs ? 'bad' : 'good'} />
            </Section>
            <Section letter="C" title="Cost" icon={Coins}>
              <Metric label="Rejected weight" value={kg(d.cost.rejectedWeight, 0)} />
              <Metric label="Good casting weight" value={kg(d.cost.goodCastingWeight, 0)} />
              <Metric label="RM consumed per kg good" value={d.cost.rmPerKgGood === null ? '—' : `${num(d.cost.rmPerKgGood, 2)} kg`} missing={d.cost.rmPerKgGood === null} sub={`${kg(d.cost.rmConsumedKg, 0)} consumed`} />
              <Metric label="Labour cost per kg" value={d.cost.labourCostPerKg === null ? '—' : inr(d.cost.labourCostPerKg, 2)} missing={d.cost.labourCostPerKg === null} sub={d.cost.labourCost !== null ? `Estimate · ${inr(d.cost.labourCost)} total` : 'Needs attendance'} />
            </Section>
            <Section letter="M" title="Management" icon={Target} footer={canKpi ? <Link to="/analytics/kpis" className="block px-4 py-2 text-xs font-medium text-brand-700 hover:underline dark:text-brand-300">Maintain management KPIs →</Link> : null}>
              {d.management.length === 0 ? <div className="col-span-3 bg-white p-4 text-sm text-slate-500 dark:bg-slate-900">No management KPIs recorded for this period.</div> : d.management.map((k) => (
                <Metric key={k.id} label={k.name} value={`${num(k.value, 2)}${k.unit ? ` ${k.unit}` : ''}`} sub={k.target ? `Target ${num(k.target, 2)} ${k.unit || ''}` : undefined}
                  tone={k.target ? ((k.higherIsBetter ? Number(k.value) >= Number(k.target) : Number(k.value) <= Number(k.target)) ? 'good' : 'bad') : undefined} />
              ))}
            </Section>
          </div>
        </div>
      )}
    </>
  );
}
