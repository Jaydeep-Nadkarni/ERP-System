import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fingerprint, Laptop, Smartphone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { del, errorMessage, get } from '../../services/api';
import { enablePasskey, passkeyAvailable, passkeyError, passkeyStore } from '../../services/passkey';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { ago } from '../../utils/format';

/** Settings → fingerprint sign-in: turn on for this browser, see and remove devices. */
export function FingerprintCard() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: devices = [] } = useQuery({ queryKey: ['auth-credentials'], queryFn: () => get('/auth/credentials') });
  const [available, setAvailable] = useState(null);
  const [ask, setAsk] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { passkeyAvailable().then(setAvailable); }, []);

  const mine = passkeyStore.get();
  const onHere = mine?.username === user.username && (!mine.id || devices.some((d) => d.credentialId === mine.id));
  const reload = () => qc.invalidateQueries({ queryKey: ['auth-credentials'] });

  const turnOn = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await enablePasskey(user, password);
      toast.success('Fingerprint sign-in is on for this browser');
      setAsk(false);
      await reload();
    } catch (err) { toast.error(passkeyError(err)); }
    setPassword('');
    setBusy(false);
  };
  const remove = async (d) => {
    try {
      await del(`/auth/credentials/${d.id}`);
      if (d.credentialId === mine?.id) passkeyStore.clear();
      toast.success(`${d.label} removed`);
      await reload();
    } catch (err) { toast.error(errorMessage(err)); }
  };

  return (
    <Card title="Fingerprint sign-in" subtitle="Use fingerprint, face or device PIN instead of your password" icon={Fingerprint}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="text-sm text-slate-600 dark:text-slate-300">
          {onHere ? 'On for this browser.' : available === false ? 'This computer or browser has no fingerprint, face or PIN sign-in set up (on Windows: Settings → Accounts → Sign-in options).' : 'Off for this browser.'}
        </div>
        {!onHere && available && <Button size="sm" variant="primary" icon={Fingerprint} onClick={() => setAsk(true)}>Turn on</Button>}
      </div>
      {devices.length === 0 && <p className="pt-3 text-xs text-slate-500">No devices yet.</p>}
      {devices.map((d) => {
        const Icon = d.type === 'DEVICE' ? Smartphone : Laptop;
        return (
          <div key={d.id} className="flex items-center gap-3 border-b border-slate-100 py-2.5 last:border-0 dark:border-slate-800">
            <Icon className="size-4 text-slate-400" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-slate-800 dark:text-slate-100">{d.label}{d.credentialId === mine?.id && <span className="ml-2 text-xs font-normal text-slate-500">this browser</span>}</div>
              <div className="text-xs text-slate-500">{d.lastUsedAt ? `Last used ${ago(d.lastUsedAt)}` : `Added ${ago(d.createdAt)}`}</div>
            </div>
            <Button size="xs" variant="danger-ghost" icon={Trash2} onClick={() => remove(d)}>Remove</Button>
          </div>
        );
      })}
      <Modal open={ask} onClose={() => { setAsk(false); setPassword(''); }} size="sm" title="Turn on fingerprint sign-in" subtitle="Enter your password once to confirm it's you">
        <form onSubmit={turnOn} className="space-y-3">
          <Field label="Password" htmlFor="fp-password"><Input id="fp-password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <div className="flex justify-end"><Button type="submit" variant="primary" icon={Fingerprint} loading={busy} disabled={!password}>Continue</Button></div>
        </form>
      </Modal>
    </Card>
  );
}
