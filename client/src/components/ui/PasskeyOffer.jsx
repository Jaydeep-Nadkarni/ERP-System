import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { enablePasskey, passkeyAvailable, passkeyError, passkeyStore } from '../../services/passkey';
import { Button } from './Button';
import { Modal } from './Modal';

/** Shown once after the first password sign-in on a browser that has a fingerprint reader / Windows Hello. */
export function PasskeyOffer() {
  const { user, passwordLogin, clearPasswordLogin } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!passwordLogin || !user || user.mustChangePassword) return undefined;
    let live = true;
    if (passkeyStore.get()?.username === user.username || passkeyStore.skipped(user.username)) return undefined;
    passkeyAvailable().then((ok) => live && setOpen(ok));
    return () => { live = false; };
  }, [passwordLogin, user]);

  const close = () => { setOpen(false); clearPasswordLogin(); };
  const turnOn = async () => {
    setBusy(true);
    try {
      await enablePasskey(user);
      toast.success('Done. Next time, sign in with your fingerprint.');
      close();
    } catch (e) { toast.error(passkeyError(e)); }
    setBusy(false);
  };

  return (
    <Modal open={open} onClose={close} size="sm" title="Sign in with your fingerprint next time?"
      footer={<><Button onClick={() => { passkeyStore.skip(user.username); close(); }}>Not now</Button><Button variant="primary" icon={Fingerprint} loading={busy} onClick={turnOn}>Turn on</Button></>}>
      <div className="flex items-start gap-3 text-sm text-slate-600 dark:text-slate-300">
        <Fingerprint className="size-10 shrink-0 text-brand-600 dark:text-brand-400" />
        <p>Use this device&apos;s fingerprint, face or PIN instead of typing your password. Your fingerprint never leaves the device. You can turn it off in Settings.</p>
      </div>
    </Modal>
  );
}
