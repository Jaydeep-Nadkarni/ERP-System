import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Bell, BellRing, CheckCheck, RefreshCw, Settings2 } from 'lucide-react';
import { get, post, put } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut } from '../../hooks/useApi';
import { PageHeader, Segmented } from '../../components/ui/Layout';
import { Card } from '../../components/ui/Card';
import { SeverityBadge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Select, Checkbox } from '../../components/ui/Field';
import { ConfirmDialog } from '../../components/ui/Modal';
import { EmptyState, ErrorState, LoadingBlock } from '../../components/ui/Feedback';
import { ago, dateTime } from '../../utils/format';

const CATS = ['INVENTORY', 'PO', 'PRODUCTION', 'QUALITY', 'PURCHASE', 'INFRASTRUCTURE'];

export default function Notifications() {
  const canAlerts = useCan('alerts.view');
  const [tab, setTab] = useState(canAlerts ? 'alerts' : 'inbox');
  return (
    <>
      <PageHeader title="Notifications" subtitle="Alerts are raised automatically from business rules, deduplicated and resolved when the condition clears" icon={Bell}
        actions={<Segmented value={tab} onChange={setTab} options={[...(canAlerts ? [{ value: 'alerts', label: 'Alert centre' }] : []), { value: 'inbox', label: 'My inbox' }, { value: 'prefs', label: 'Preferences' }]} />} />
      {tab === 'alerts' && <AlertCentre />}
      {tab === 'inbox' && <Inbox />}
      {tab === 'prefs' && <Preferences />}
    </>
  );
}

function AlertCentre() {
  const canManage = useCan('alerts.manage');
  const [status, setStatus] = useState('OPEN,ACKNOWLEDGED');
  const [category, setCategory] = useState('');
  const [resolve, setResolve] = useState(null);
  const q = useQuery({ queryKey: ['alerts', status, category], queryFn: () => get('/alerts', { status, category: category || undefined, pageSize: 200 }) });
  const ack = useMut((id) => post(`/alerts/${id}/acknowledge`), { success: 'Acknowledged', invalidate: [['alerts']] });
  const res = useMut(({ id, note }) => post(`/alerts/${id}/resolve`, { note }), { success: 'Resolved', invalidate: [['alerts']], onSuccess: () => setResolve(null) });
  const scan = useMut(() => post('/alerts/scan'), { success: 'Alert rules re-evaluated', invalidate: [['alerts'], ['notifications']] });
  const counts = q.data?.counts || [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {CATS.map((c) => {
          const n = counts.filter((x) => x.category === c).reduce((a, x) => a + x.count, 0);
          const hi = counts.filter((x) => x.category === c && ['HIGH', 'CRITICAL'].includes(x.severity)).reduce((a, x) => a + x.count, 0);
          return (
            <button key={c} type="button" onClick={() => setCategory(category === c ? '' : c)} className={clsx('card p-3 text-left transition hover:border-brand-300', category === c && 'ring-2 ring-brand-500')}>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{c.toLowerCase()}</div>
              <div className="tabular mt-1 text-2xl font-semibold">{n}</div>
              <div className="text-xs text-slate-500">{hi ? <span className="text-rose-600">{hi} high / critical</span> : 'open alerts'}</div>
            </button>
          );
        })}
      </div>
      <Card noPad title="Alerts" actions={<>
        <Segmented value={status} onChange={setStatus} options={[{ value: 'OPEN,ACKNOWLEDGED', label: 'Active' }, { value: 'OPEN', label: 'Open' }, { value: 'ACKNOWLEDGED', label: 'Acknowledged' }, { value: 'RESOLVED', label: 'Resolved' }]} />
        {canManage && <Button size="sm" icon={RefreshCw} loading={scan.isPending} onClick={() => scan.mutate()}>Re-evaluate</Button>}
      </>}>
        {q.isLoading ? <LoadingBlock /> : q.isError ? <ErrorState error={q.error} /> : q.data.data.length === 0 ? <EmptyState icon={BellRing} title="No alerts" message="Nothing needs attention right now." /> : (
          <ul className="divide-soft">
            {q.data.data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <SeverityBadge severity={a.severity} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.link ? <Link to={a.link} className="text-[13px] font-semibold text-slate-900 hover:underline dark:text-white">{a.title}</Link> : <span className="text-[13px] font-semibold">{a.title}</span>}
                    <span className="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{a.category}</span>
                    {a.status !== 'OPEN' && <StatusBadge status={a.status} />}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{a.message}</p>
                  <p className="mt-1 text-[11px] text-slate-400">First seen {dateTime(a.firstSeenAt)} · last {ago(a.lastSeenAt)} · seen {a.occurrences}×{a.resolvedAt ? ` · resolved ${dateTime(a.resolvedAt)}${a.resolutionNote ? ` (${a.resolutionNote})` : ''}` : ''}</p>
                </div>
                {canManage && a.status !== 'RESOLVED' && (
                  <div className="flex gap-1">
                    {a.status === 'OPEN' && <Button size="xs" variant="ghost" onClick={() => ack.mutate(a.id)}>Acknowledge</Button>}
                    <Button size="xs" onClick={() => setResolve(a)}>Resolve</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ConfirmDialog open={!!resolve} onClose={() => setResolve(null)} requireReason reasonLabel="Resolution note" title="Resolve alert manually?" message="If the underlying condition still exists the alert will be raised again on the next evaluation." confirmLabel="Resolve" loading={res.isPending} onConfirm={(note) => res.mutate({ id: resolve.id, note })} />
    </div>
  );
}

function Inbox() {
  const [unread, setUnread] = useState(false);
  const q = useQuery({ queryKey: ['notifications', 'inbox', unread], queryFn: () => get('/notifications', { pageSize: 100, unread: unread ? 'true' : undefined }) });
  const readAll = useMut(() => post('/notifications/read-all'), { success: 'All marked read', invalidate: [['notifications']] });
  const read = useMut((ids) => post('/notifications/read', { ids }), { invalidate: [['notifications']] });
  return (
    <Card noPad title={`Inbox${q.data ? ` · ${q.data.unread} unread` : ''}`} actions={<><Checkbox label="Unread only" checked={unread} onChange={(e) => setUnread(e.target.checked)} /><Button size="sm" icon={CheckCheck} onClick={() => readAll.mutate()}>Mark all read</Button></>}>
      {q.isLoading ? <LoadingBlock /> : !q.data?.data.length ? <EmptyState icon={Bell} title="No notifications" /> : (
        <ul className="divide-soft">
          {q.data.data.map((n) => (
            <li key={n.id} className={clsx('flex gap-3 px-4 py-3', !n.readAt && 'bg-brand-50/40 dark:bg-brand-950/20')} onClick={() => !n.readAt && read.mutate([n.id])}>
              <SeverityBadge severity={n.severity} />
              <div className="min-w-0 flex-1">{n.link ? <Link to={n.link} className="text-[13px] font-semibold hover:underline">{n.title}</Link> : <span className="text-[13px] font-semibold">{n.title}</span>}<p className="text-xs text-slate-600 dark:text-slate-400">{n.message}</p></div>
              <span className="shrink-0 text-[11px] text-slate-400">{ago(n.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Preferences() {
  const q = useQuery({ queryKey: ['notifications', 'prefs'], queryFn: () => get('/notifications/preferences') });
  const [prefs, setPrefs] = useState(null);
  const rows = prefs || q.data || [];
  const save = useMut((p) => put('/notifications/preferences', { preferences: p }), { success: 'Preferences saved', invalidate: [['notifications']], onSuccess: () => setPrefs(null) });
  const set = (i, patch) => setPrefs(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Card title="Notification preferences" icon={Settings2} subtitle="You only receive alerts for areas your role can access. Email delivery will be added later." className="max-w-3xl"
      actions={<Button size="sm" variant="primary" disabled={!prefs} loading={save.isPending} onClick={() => save.mutate(rows)}>Save</Button>}>
      {q.isLoading ? <LoadingBlock /> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500"><th className="py-2">Category</th><th>In-app</th><th>Mute</th><th>Minimum severity</th><th className="text-slate-400">Email (coming)</th></tr></thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.category} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-2 font-medium">{p.category.toLowerCase()}</td>
                <td><input type="checkbox" className="accent-brand-700" checked={p.inApp} onChange={(e) => set(i, { inApp: e.target.checked })} /></td>
                <td><input type="checkbox" className="accent-brand-700" checked={p.muted} onChange={(e) => set(i, { muted: e.target.checked })} /></td>
                <td><Select className="h-8 w-36" value={p.minSeverity} onChange={(e) => set(i, { minSeverity: e.target.value })} options={['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']} /></td>
                <td><input type="checkbox" disabled checked={p.email} readOnly /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
