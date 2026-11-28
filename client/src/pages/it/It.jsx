import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, Database, HardDrive, KeyRound, LayoutDashboard, RefreshCw, ScrollText, Server, Wrench } from 'lucide-react';
import { get, post } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid, Segmented } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { ResourcePage } from '../../components/data/ResourcePage';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ErrorState, LoadingBlock } from '../../components/ui/Feedback';
import { bytes, date, dateTime, num } from '../../utils/format';

const ASSET_COLUMNS = [
  { key: 'assetTag', header: 'Asset tag', width: 100 }, { key: 'name', header: 'Name', required: true, width: 200 },
  { key: 'category', header: 'Category', type: 'select', required: true, width: 130, options: ['SERVER', 'NETWORK', 'STORAGE', 'WORKSTATION', 'PRINTER', 'UPS', 'OTHER'].map((v) => ({ value: v, label: v })) },
  { key: 'hostname', header: 'Hostname', width: 120 }, { key: 'ipAddress', header: 'IP address', width: 130 }, { key: 'macAddress', header: 'MAC', width: 140 },
  { key: 'os', header: 'Operating system', width: 170 }, { key: 'cpu', header: 'CPU', width: 100 }, { key: 'ramGb', header: 'RAM GB', type: 'number', width: 80 },
  { key: 'storageGb', header: 'Storage GB', type: 'number', width: 100 }, { key: 'diskUsedPct', header: 'Disk used %', type: 'number', width: 100 },
  { key: 'location', header: 'Location', width: 130 }, { key: 'serialNo', header: 'Serial no.', width: 120 },
  { key: 'status', header: 'Status', type: 'select', width: 110, options: ['ACTIVE', 'IN_REPAIR', 'SPARE', 'RETIRED'].map((v) => ({ value: v, label: v })) },
  { key: 'warrantyUntil', header: 'Warranty until', type: 'date', width: 130 }, { key: 'notes', header: 'Notes', width: 200 },
];

export default function It() {
  return (
    <>
      <PageHeader title="IT infrastructure" subtitle="Servers, network, services, backups, licences and system logs — restricted to IT" icon={Server} />
      <NavTabs items={[
        { to: 'overview', label: 'Overview', icon: LayoutDashboard }, { to: 'assets', label: 'Hardware & network', icon: HardDrive }, { to: 'services', label: 'Services', icon: Activity },
        { to: 'backups', label: 'Backups', icon: Database }, { to: 'licenses', label: 'Licences', icon: KeyRound }, { to: 'maintenance', label: 'Maintenance', icon: Wrench }, { to: 'logs', label: 'System logs', icon: ScrollText },
      ]} />
      <Routes>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<Overview />} />
        <Route path="assets" element={<ResourcePage resource="it-assets" rowLabel="asset" columns={ASSET_COLUMNS} newRowDefaults={{ status: 'ACTIVE', category: 'WORKSTATION' }} />} />
        <Route path="services" element={<ResourcePage resource="app-services" rowLabel="service" columns={[
          { key: 'name', header: 'Service', required: true, width: 200 }, { key: 'serviceType', header: 'Type', type: 'select', required: true, width: 110, options: ['WEB', 'API', 'DATABASE', 'BACKUP', 'OTHER'].map((v) => ({ value: v, label: v })) },
          { key: 'hostAssetId', header: 'Host', type: 'lookup', source: 'it-assets', display: (r) => r.hostAsset?.name, width: 180 }, { key: 'url', header: 'Health-check URL', width: 260 },
          { key: 'port', header: 'Port', type: 'number', width: 80 }, { key: 'version', header: 'Version', width: 90 }, { key: 'monitor', header: 'Monitor', type: 'bool', width: 80 },
          { key: 'status', header: 'Status', type: 'computed', width: 90 }, { key: 'lastCheckedAt', header: 'Last check', type: 'computed', get: (r) => dateTime(r.lastCheckedAt), width: 150 },
        ]} newRowDefaults={{ serviceType: 'WEB', monitor: true }} />} />
        <Route path="backups" element={<ResourcePage resource="backup-records" rowLabel="backup" columns={[
          { key: 'startedAt', header: 'Started', type: 'computed', get: (r) => dateTime(r.startedAt), width: 160 }, { key: 'status', header: 'Status', type: 'select', options: ['SUCCESS', 'FAILED', 'RUNNING'].map((v) => ({ value: v, label: v })), width: 100 },
          { key: 'backupType', header: 'Type', width: 80 }, { key: 'size', header: 'Size', type: 'computed', get: (r) => bytes(r.sizeBytes), width: 90 }, { key: 'location', header: 'Location', width: 360 }, { key: 'message', header: 'Message', width: 240 },
        ]} />} />
        <Route path="licenses" element={<ResourcePage resource="software-licenses" rowLabel="licence" columns={[
          { key: 'name', header: 'Software', required: true, width: 200 }, { key: 'vendor', header: 'Vendor', width: 140 }, { key: 'licenseType', header: 'Type', width: 110 },
          { key: 'seats', header: 'Seats', type: 'number', width: 70 }, { key: 'seatsUsed', header: 'Used', type: 'number', width: 70 }, { key: 'reference', header: 'Contract / invoice ref.', width: 170 },
          { key: 'purchasedOn', header: 'Purchased', type: 'date', width: 120 }, { key: 'expiresOn', header: 'Expires', type: 'date', width: 120 }, { key: 'cost', header: 'Cost ₹', type: 'number', width: 100 }, { key: 'notes', header: 'Notes', width: 200 },
        ]} />} />
        <Route path="maintenance" element={<ResourcePage resource="maintenance-records" rowLabel="record" columns={[
          { key: 'assetId', header: 'Asset', type: 'lookup', source: 'it-assets', display: (r) => r.asset?.name, width: 200 }, { key: 'maintenanceDate', header: 'Date', type: 'date', required: true, width: 120 },
          { key: 'type', header: 'Type', type: 'select', required: true, options: ['PREVENTIVE', 'CORRECTIVE', 'UPGRADE'].map((v) => ({ value: v, label: v })), width: 120 },
          { key: 'description', header: 'Description', required: true, width: 300 }, { key: 'performedBy', header: 'Performed by', width: 150 }, { key: 'cost', header: 'Cost ₹', type: 'number', width: 90 }, { key: 'nextDueDate', header: 'Next due', type: 'date', width: 120 },
        ]} newRowDefaults={{ type: 'PREVENTIVE' }} />} />
        <Route path="logs" element={<Logs />} />
      </Routes>
    </>
  );
}

function Overview() {
  const canManage = useCan('it.manage');
  const q = useQuery({ queryKey: ['it', 'overview'], queryFn: () => get('/it/overview'), refetchInterval: 60000 });
  const run = useMut(() => post('/it/checks/run'), { success: 'Checks complete', invalidate: [['it']] });
  const d = q.data;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  if (!d) return <LoadingBlock rows={8} />;
  const lastOk = d.backups.find((b) => b.status === 'SUCCESS');
  return (
    <div className="space-y-4">
      <div className="flex justify-end">{canManage && <Button size="sm" icon={RefreshCw} loading={run.isPending} onClick={() => run.mutate()}>Run checks now</Button>}</div>
      <Grid cols={4}>
        <StatCard label="Assets" value={d.assets} sub={`${d.byCategory.filter((c) => c.status === 'ACTIVE').reduce((a, c) => a + c.count, 0)} active`} icon={HardDrive} />
        <StatCard label="Services up" value={`${d.services.filter((s) => s.status === 'UP').length} / ${d.services.length}`} icon={Activity} tone={d.services.some((s) => s.status === 'DOWN') ? 'danger' : undefined} />
        <StatCard label="Last successful backup" value={lastOk ? date(lastOk.startedAt) : 'None'} sub={lastOk ? bytes(lastOk.sizeBytes) : 'Start the backup service'} icon={Database} tone={!lastOk ? 'danger' : undefined} />
        <StatCard label="Database size" value={bytes(d.database.sizeBytes)} sub={`${d.database.connections.total} connections · ${d.database.version}`} icon={Server} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card noPad title="Application services">
          <DataTable searchable={false} dense data={d.services} columns={[{ key: 'name', header: 'Service' }, { key: 'serviceType', header: 'Type' }, { key: 'host', header: 'Host', accessor: (r) => r.hostAsset?.name }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }, { key: 'uptimePct', header: 'Uptime (last 288 checks)', align: 'right', cell: (r) => (r.uptimePct === null ? '—' : `${r.uptimePct}%`) }, { key: 'avgLatencyMs', header: 'Latency', align: 'right', cell: (r) => (r.avgLatencyMs === null ? '—' : `${r.avgLatencyMs} ms`) }, { key: 'lastCheckedAt', header: 'Checked', cell: (r) => dateTime(r.lastCheckedAt) }]} />
        </Card>
        <Card noPad title="Recent backups">
          <DataTable searchable={false} dense data={d.backups} columns={[{ key: 'startedAt', header: 'Started', cell: (r) => dateTime(r.startedAt) }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }, { key: 'sizeBytes', header: 'Size', align: 'right', cell: (r) => bytes(r.sizeBytes) }, { key: 'message', header: 'Message' }]} />
        </Card>
        <Card title="Server (API host)">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {Object.entries({ Hostname: d.host.hostname, Platform: d.host.platform, CPUs: d.host.cpus, Memory: `${d.host.freeMemGb} GB free of ${d.host.totalMemGb} GB`, 'Host uptime': `${d.host.uptimeHours} h`, 'API uptime': `${d.host.apiUptimeHours} h`, Node: d.host.nodeVersion, Database: d.database.name }).map(([k, v]) => <div key={k}><dt className="text-[11px] uppercase tracking-wide text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>)}
          </dl>
        </Card>
        <Card noPad title="Largest tables">
          <DataTable searchable={false} dense data={d.database.largestTables} columns={[{ key: 'table', header: 'Table' }, { key: 'rows', header: 'Rows', align: 'right', cell: (r) => num(r.rows, 0) }, { key: 'bytes', header: 'Size', align: 'right', cell: (r) => bytes(r.bytes) }]} />
        </Card>
        <Card noPad title="Licences">
          <DataTable searchable={false} dense data={d.licenses} columns={[{ key: 'name', header: 'Software' }, { key: 'seats', header: 'Seats', align: 'right', cell: (r) => `${r.seatsUsed ?? '—'} / ${r.seats ?? '—'}` }, { key: 'expiresOn', header: 'Expires', cell: (r) => <span className={r.expiresOn && new Date(r.expiresOn) < new Date(Date.now() + 30 * 864e5) ? 'font-semibold text-amber-600' : ''}>{date(r.expiresOn)}</span> }]} />
        </Card>
        <Card noPad title="Maintenance due (30 days)">
          <DataTable searchable={false} dense data={d.maintenanceDue} emptyTitle="Nothing due" columns={[{ key: 'asset', header: 'Asset', accessor: (r) => r.asset?.name }, { key: 'description', header: 'Last work' }, { key: 'nextDueDate', header: 'Next due', cell: (r) => date(r.nextDueDate) }]} />
        </Card>
      </div>
    </div>
  );
}

function Logs() {
  const [level, setLevel] = useState('warn');
  const q = useQuery({ queryKey: ['it', 'logs', level], queryFn: () => get('/it/logs', { level, lines: 300 }), refetchInterval: 30000 });
  const LEVEL = { 30: 'info', 40: 'warn', 50: 'error', 60: 'fatal', 20: 'debug' };
  return (
    <Card noPad title="Application log" subtitle="Structured log written by the API (server/logs/app.log)" actions={<Segmented value={level} onChange={setLevel} options={[{ value: 'info', label: 'Info+' }, { value: 'warn', label: 'Warnings+' }, { value: 'error', label: 'Errors' }]} />}>
      <DataTable data={q.data || []} loading={q.isLoading} error={q.error} dense pageSize={100} columns={[
        { key: 'time', header: 'Time', cell: (r) => dateTime(r.time) }, { key: 'level', header: 'Level', cell: (r) => <StatusBadge status={r.level >= 50 ? 'FAILED' : r.level >= 40 ? 'WARNING' : 'ACTIVE'} />, accessor: (r) => LEVEL[r.level] },
        { key: 'msg', header: 'Message', nowrap: false }, { key: 'url', header: 'URL' }, { key: 'status', header: 'HTTP', align: 'right' }, { key: 'err', header: 'Error', nowrap: false },
      ]} />
    </Card>
  );
}
