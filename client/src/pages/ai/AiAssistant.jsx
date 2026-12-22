import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Info, Lightbulb, RefreshCw, ShieldCheck, Sparkles, TrendingDown, UserCheck } from 'lucide-react';
import { PageHeader, Segmented } from '../../components/ui/Layout';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback';
import { Button } from '../../components/ui/Button';
import { ChatPanel } from '../../components/ai/ChatPanel';
import { get } from '../../services/api';

const SECTION_LABEL = { management: 'Plant overview', production: 'Production', quality: 'Quality', dispatch: 'Dispatch', purchase: 'Purchase', inventory: 'Inventory', sqpdcm: 'SQPDCM' };
const TONE = {
  good: { icon: CheckCircle2, cls: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-400' },
  warn: { icon: AlertTriangle, cls: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-400' },
  bad: { icon: TrendingDown, cls: 'text-rose-600 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-400' },
  info: { icon: Info, cls: 'text-brand-700 bg-brand-50 dark:bg-brand-950 dark:text-brand-300' },
};

function Insights({ sections }) {
  const [section, setSection] = useState(sections[0]);
  const { range, setRange, params } = useDateRange('thisMonth');
  const [refresh, setRefresh] = useState(0);
  const force = useRef(false);
  const q = useQuery({
    queryKey: ['ai', 'insights', section, params, refresh],
    queryFn: () => { const f = force.current; force.current = false; return get(`/ai/insights/${section}`, { ...params, refresh: f ? 'true' : undefined }); },
    enabled: !!section, staleTime: 15 * 60 * 1000, retry: false,
  });
  const d = q.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented value={section} onChange={setSection} options={sections.map((s) => ({ value: s, label: SECTION_LABEL[s] || s }))} />
        <div className="flex items-center gap-2">
          <DateRangePicker range={range} onChange={setRange} />
          <Button size="sm" icon={RefreshCw} loading={q.isFetching} onClick={() => { force.current = true; setRefresh((n) => n + 1); }}>Regenerate</Button>
        </div>
      </div>

      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading || !d ? (
        <div className="space-y-3"><Skeleton className="h-24" /><div className="grid gap-3 md:grid-cols-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div></div>
      ) : (
        <>
          <section className="card relative overflow-hidden p-5">
            <div className="absolute inset-y-0 left-0 w-1 bg-molten-500" />
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300"><Sparkles className="size-3.5" />AI summary · {d.range?.label}</div>
            <p className="mt-2 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">{d.summary}</p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              {d.verification?.ok
                ? <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><ShieldCheck className="size-3" />Figures checked against the analytics data</span>
                : d.verification && <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400"><AlertTriangle className="size-3" />Could not match: {d.verification.unverified.join(', ')} — verify on the Analytics page</span>}
              <span>Generated {new Date(d.generatedAt).toLocaleString('en-IN')}{d.cached ? ' (cached)' : ''}</span>
            </div>
          </section>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {d.highlights.map((h, i) => {
              const t = TONE[h.tone] || TONE.info; const Icon = t.icon;
              return (
                <div key={i} className="card p-4">
                  <div className="flex items-start gap-3">
                    <span className={clsx('rounded-lg p-1.5', t.cls)}><Icon className="size-4" /></span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-slate-900 dark:text-white">{h.title}</div>
                      {h.metric && <div className="mt-0.5 text-lg font-semibold tabular text-slate-900 dark:text-white">{h.metric}</div>}
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{h.detail}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card">
              <div className="card-header"><h3 className="card-title flex items-center gap-2"><AlertTriangle className="size-4 text-amber-500" />Risks to watch</h3></div>
              <ul className="divide-soft">{d.risks.length ? d.risks.map((r, i) => <li key={i} className="px-4 py-3"><div className="text-sm font-medium text-slate-900 dark:text-white">{r.title}</div><p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{r.detail}</p></li>) : <li className="px-4 py-6 text-center text-xs text-slate-500">No significant risks identified.</li>}</ul>
            </section>
            <section className="card">
              <div className="card-header"><h3 className="card-title flex items-center gap-2"><Lightbulb className="size-4 text-molten-600" />Recommended actions</h3></div>
              <ul className="divide-soft">{d.actions.map((a, i) => (
                <li key={i} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2"><div className="text-sm font-medium text-slate-900 dark:text-white">{a.title}</div>{a.owner && <span className="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"><UserCheck className="size-3" />{a.owner}</span>}</div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{a.detail}</p>
                </li>
              ))}</ul>
            </section>
          </div>
          <p className="text-center text-[11px] text-slate-400">Numbers come from the ERP analytics engine; the narrative is AI-generated ({d.model}) and should be reviewed before acting on it.</p>
        </>
      )}
    </div>
  );
}

export default function AiAssistant() {
  const status = useQuery({ queryKey: ['ai', 'status'], queryFn: () => get('/ai/status'), staleTime: 300000 });
  const sections = status.data?.sections || [];
  const [tab, setTab] = useState('chat');
  if (status.data?.switchedOff) {
    return (
      <div className="space-y-4">
        <PageHeader title="AI Assistant" subtitle="Ask questions in plain language about live ERP data" icon={Sparkles} />
        <section className="card"><EmptyState icon={Sparkles} title="The AI assistant is switched off" message="An administrator switched it off for the whole system (Administration → Settings → AI assistant)." /></section>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PageHeader title="AI Assistant" subtitle={`Ask questions in plain language and get AI insights on live ERP data${status.data?.model ? ` · ${status.data.model}` : ''}`} icon={Sparkles}
        actions={sections.length > 0 && <Segmented value={tab} onChange={setTab} options={[{ value: 'chat', label: 'Ask' }, { value: 'insights', label: 'AI Insights' }]} />} />
      {tab === 'chat' || !sections.length
        ? <section className="card h-[calc(100vh-13rem)] min-h-[480px] overflow-hidden"><ChatPanel /></section>
        : <Insights sections={sections} />}
    </div>
  );
}
