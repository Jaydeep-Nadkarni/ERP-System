import { useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileUp, History, KeyRound, Plus, ScrollText, Settings, ShieldCheck, Users } from 'lucide-react';
import { get, post, patch, put } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useMut, usePagedList } from '../../hooks/useApi';
import { PageHeader, NavTabs } from '../../components/ui/Layout';
import { Switch } from '../../components/ui/Switch';
import { Card } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { Modal } from '../../components/ui/Modal';
import { LoadingBlock, ErrorState } from '../../components/ui/Feedback';
import { dateTime, ago, titleCase } from '../../utils/format';
import { ImportWizard, ImportHistory } from './ImportWizard';

export default function Admin() {
  const { can } = useAuth();
  const tabs = [
    can('admin.users') && { to: 'users', label: 'Users', icon: Users },
    can('admin.roles', 'admin.users') && { to: 'roles', label: 'Roles & permissions', icon: ShieldCheck },
    can('admin.settings') && { to: 'settings', label: 'Settings', icon: Settings },
    can('audit.view') && { to: 'audit', label: 'Audit trail', icon: ScrollText },
    can('import.run') && { to: 'import', label: 'Excel import', icon: FileUp },
    can('import.run') && { to: 'import-history', label: 'Import history', icon: History },
  ].filter(Boolean);
  return (
    <>
      <PageHeader title="Administration" subtitle="Users, access control, business-rule settings, audit trail and data import" icon={Settings} />
      <NavTabs items={tabs} />
      <Routes>
        <Route index element={<Navigate to={tabs[0]?.to || 'users'} replace />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="roles" element={<RolesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="import" element={<ImportWizard />} />
        <Route path="import-history" element={<ImportHistory />} />
      </Routes>
    </>
  );
}

function UsersPage() {
  const q = useQuery({ queryKey: ['admin', 'users'], queryFn: () => get('/admin/users') });
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => get('/admin/roles') });
  const [edit, setEdit] = useState(null);
  const [pw, setPw] = useState(null);
  const roleOptions = (roles.data || []).map((r) => ({ value: r.id, label: r.name }));
  const save = useMut((u) => (u.id ? patch(`/admin/users/${u.id}`, { fullName: u.fullName, email: u.email, roleId: Number(u.roleId), departmentId: u.departmentId || null, status: u.status }) : post('/admin/users', { ...u, roleId: Number(u.roleId), departmentId: u.departmentId || null })), { success: 'User saved', invalidate: [['admin', 'users']], onSuccess: () => setEdit(null) });
  const reset = useMut(({ id, password }) => post(`/admin/users/${id}/reset-password`, { password }), { success: 'Password reset — the user must change it at next sign-in', onSuccess: () => setPw(null) });
  return (
    <Card noPad title="Users" actions={<Button size="sm" variant="primary" icon={Plus} onClick={() => setEdit({ username: '', fullName: '', email: '', roleId: '', departmentId: null, password: '' })}>New user</Button>}>
      <DataTable data={q.data || []} loading={q.isLoading} error={q.error} columns={[
        { key: 'username', header: 'Username' }, { key: 'fullName', header: 'Name' }, { key: 'role', header: 'Role', accessor: (r) => r.role.name }, { key: 'department', header: 'Department', accessor: (r) => r.department?.name },
        { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }, { key: 'lastLoginAt', header: 'Last sign-in', cell: (r) => (r.lastLoginAt ? ago(r.lastLoginAt) : 'never') },
        { key: 'act', header: '', sortable: false, cell: (r) => <div className="flex justify-end gap-1"><Button size="xs" variant="ghost" onClick={() => setEdit({ ...r, roleId: r.role.id, departmentId: r.department?.id || null })}>Edit</Button><Button size="xs" variant="ghost" icon={KeyRound} onClick={() => setPw({ id: r.id, username: r.username, password: '' })}>Reset password</Button></div> },
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} size="sm" title={edit?.id ? `Edit ${edit.username}` : 'New user'} footer={<Button variant="primary" loading={save.isPending} disabled={!edit?.fullName || !edit?.roleId || (!edit?.id && (!edit?.username || (edit?.password || '').length < 8))} onClick={() => save.mutate(edit)}>Save</Button>}>
        {edit && <div className="space-y-3">
          {!edit.id && <Field label="Username" required hint="Lowercase letters, numbers, dot, dash"><Input value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value.toLowerCase() })} /></Field>}
          <Field label="Full name" required><Input value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={edit.email || ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
          <Field label="Role" required><Select value={edit.roleId} onChange={(e) => setEdit({ ...edit, roleId: e.target.value })} placeholder="Select role" options={roleOptions} /></Field>
          <Field label="Department"><SearchSelect source="departments" value={edit.departmentId} onChange={(v) => setEdit({ ...edit, departmentId: v })} /></Field>
          {edit.id && <Field label="Status"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} options={['ACTIVE', 'DISABLED']} /></Field>}
          {!edit.id && <Field label="Initial password" required hint="The user must change it at first sign-in"><Input type="password" autoComplete="new-password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></Field>}
        </div>}
      </Modal>
      <Modal open={!!pw} onClose={() => setPw(null)} size="sm" title={`Reset password for ${pw?.username}`} footer={<Button variant="primary" loading={reset.isPending} disabled={(pw?.password || '').length < 8} onClick={() => reset.mutate(pw)}>Reset</Button>}>
        {pw && <Field label="New temporary password" hint="At least 8 characters with letters and numbers. All the user's sessions are signed out."><Input type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>}
      </Modal>
    </Card>
  );
}

function RolesPage() {
  const { can } = useAuth();
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => get('/admin/roles') });
  const perms = useQuery({ queryKey: ['admin', 'permissions'], queryFn: () => get('/admin/permissions'), enabled: can('admin.roles') });
  const [roleId, setRoleId] = useState(null);
  const role = roles.data?.find((r) => r.id === roleId) || roles.data?.[1];
  const [sel, setSel] = useState(new Set());
  useEffect(() => { if (role) setSel(new Set(role.permissions)); }, [role?.id, roles.data]); // eslint-disable-line
  const save = useMut((keys) => put(`/admin/roles/${role.id}/permissions`, { permissions: keys }), { success: 'Permissions updated — takes effect within 30 seconds', invalidate: [['admin', 'roles']] });
  const byModule = useMemo(() => (perms.data || []).reduce((a, p) => { (a[p.module] = a[p.module] || []).push(p); return a; }, {}), [perms.data]);
  if (roles.isLoading) return <LoadingBlock />;
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Card noPad title="Roles">
        <ul className="divide-soft">
          {(roles.data || []).map((r) => (
            <li key={r.id}><button type="button" onClick={() => setRoleId(r.id)} className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-[13px] ${role?.id === r.id ? 'bg-brand-50 font-semibold dark:bg-brand-950' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}><span>{r.name}</span><span className="text-[11px] text-slate-400">{r._count.users} users</span></button></li>
          ))}
        </ul>
      </Card>
      {role && (
        <Card title={role.name} subtitle={role.code === 'SUPER_ADMIN' ? 'Super Admin always has every permission' : `${sel.size} permission(s)`} actions={can('admin.roles') && role.code !== 'SUPER_ADMIN' && <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate([...sel])}>Save permissions</Button>}>
          {!perms.data ? <p className="text-sm text-slate-500">{role.permissions.join(', ')}</p> : (
            <div className="grid gap-4 md:grid-cols-2">
              {Object.entries(byModule).map(([mod, list]) => (
                <div key={mod} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{mod}</div>
                  {list.map((p) => (
                    <label key={p.key} className="flex cursor-pointer items-start gap-2 py-1 text-[13px]">
                      <input type="checkbox" className="mt-0.5 accent-brand-700" disabled={role.code === 'SUPER_ADMIN' || !can('admin.roles')} checked={role.code === 'SUPER_ADMIN' || sel.has(p.key)} onChange={(e) => { const s = new Set(sel); e.target.checked ? s.add(p.key) : s.delete(p.key); setSel(s); }} />
                      <span><span className="font-medium text-slate-800 dark:text-slate-200">{p.description}</span><span className="block font-mono text-[10px] text-slate-400">{p.key}</span></span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function SettingsPage() {
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => get('/admin/settings') });
  const [vals, setVals] = useState({});
  const save = useMut(({ key, value }) => put(`/admin/settings/${key}`, { value }), { success: 'Setting saved', invalidate: [['admin', 'settings'], ['meta']], onSuccess: (_, v) => setVals((p) => { const n = { ...p }; delete n[v.key]; return n; }) });
  if (q.isError) return <ErrorState error={q.error} />;
  if (!q.data) return <LoadingBlock />;
  const groups = q.data.reduce((a, s) => { const g = s.key.split('.')[0]; (a[g] = a[g] || []).push(s); return a; }, {});
  const val = (key) => q.data.find((x) => x.key === key)?.value !== false;
  const aiCard = (
    <Card title="AI assistant" subtitle="Switch the assistant on or off for every user of this system" className="lg:col-span-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <Switch checked={val('ai.enabled')} onChange={(v) => save.mutate({ key: 'ai.enabled', value: v })} label="AI assistant enabled"
          description="Off = the AI page, the chat and AI insights are disabled for everyone, and the server refuses AI requests." />
        <Switch checked={val('ai.askButton')} disabled={!val('ai.enabled')} onChange={(v) => save.mutate({ key: 'ai.askButton', value: v })} label="Show the “Ask AI” button"
          description="The floating button at the bottom-right of every page. Users can also hide it for themselves in their own Settings." />
      </div>
    </Card>
  );
  const parse = (s, raw) => (typeof s.default === 'number' || (s.default === null && /cost|pct|days|factor/i.test(s.key)) ? (raw === '' ? null : Number(raw)) : typeof s.default === 'boolean' ? raw === 'true' : raw);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {aiCard}
      {Object.entries(groups).filter(([g]) => g !== 'ai').map(([g, list]) => (
        <Card key={g} title={titleCase(g)} noPad>
          <ul className="divide-soft">
            {list.map((s) => {
              const cur = s.key in vals ? vals[s.key] : s.value === null ? '' : String(s.value);
              const dirty = s.key in vals;
              return (
                <li key={s.key} className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1"><div className="font-mono text-[11px] text-slate-400">{s.key}</div><div className="text-[13px] text-slate-700 dark:text-slate-200">{s.description}</div></div>
                    {typeof s.default === 'boolean' ? (
                      <Select className="h-8 w-28" value={cur} onChange={(e) => setVals({ ...vals, [s.key]: e.target.value })} options={['true', 'false']} />
                    ) : /valuationMethod|producedBasis|contractRateUnit/.test(s.key) ? (
                      <Select className="h-8 w-40" value={cur} onChange={(e) => setVals({ ...vals, [s.key]: e.target.value })} options={{ 'inventory.valuationMethod': ['WEIGHTED_AVG', 'LATEST'], 'po.producedBasis': ['GOOD', 'GROSS'], 'hr.contractRateUnit': ['PER_KG', 'PER_PIECE'] }[s.key]} />
                    ) : <Input className="h-8 w-40" value={cur} onChange={(e) => setVals({ ...vals, [s.key]: e.target.value })} />}
                    <Button size="sm" variant={dirty ? 'primary' : 'ghost'} disabled={!dirty} loading={save.isPending && save.variables?.key === s.key} onClick={() => save.mutate({ key: s.key, value: parse(s, cur) })}>Save</Button>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">Default: {String(s.default)}</div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function AuditPage() {
  const [module, setModule] = useState('');
  const list = usePagedList(['admin', 'audit'], '/admin/audit', { pageSize: 50, filters: { module: module || undefined } });
  const [view, setView] = useState(null);
  return (
    <Card noPad title="Audit trail" subtitle="Every important change with user, time, previous and new values, and reason">
      <DataTable server={{ ...list.server, onSearch: undefined }} searchable={false} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} onRowClick={setView} dense
        toolbar={<Select className="h-8 w-44 text-[13px]" value={module} onChange={(e) => setModule(e.target.value)} placeholder="All modules" options={['auth', 'admin', 'masters', 'inventory', 'purchase', 'po', 'dispatch', 'production', 'quality', 'hr', 'it', 'import', 'alerts']} />}
        columns={[
          { key: 'createdAt', header: 'When', cell: (r) => dateTime(r.createdAt) }, { key: 'user', header: 'User', accessor: (r) => r.user?.username || 'system' },
          { key: 'action', header: 'Action', cell: (r) => titleCase(r.action) }, { key: 'module', header: 'Module' }, { key: 'entity', header: 'Entity' }, { key: 'entityId', header: 'ID' },
          { key: 'reason', header: 'Reason', nowrap: false }, { key: 'ipAddress', header: 'IP', hidden: true },
        ]} />
      <Modal open={!!view} onClose={() => setView(null)} size="lg" title={view && `${titleCase(view.action)} · ${view.entity} #${view.entityId ?? ''}`} subtitle={view && `${dateTime(view.createdAt)} by ${view.user?.fullName || 'system'}`}>
        {view && <div className="grid gap-4 md:grid-cols-2">
          <div><div className="mb-1 text-xs font-semibold uppercase text-slate-500">Previous value</div><pre className="max-h-96 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] dark:bg-slate-950">{JSON.stringify(view.before, null, 2) || '—'}</pre></div>
          <div><div className="mb-1 text-xs font-semibold uppercase text-slate-500">New value</div><pre className="max-h-96 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] dark:bg-slate-950">{JSON.stringify(view.after, null, 2) || '—'}</pre></div>
          {view.reason && <p className="md:col-span-2 text-sm italic">Reason: {view.reason}</p>}
        </div>}
      </Modal>
    </Card>
  );
}
