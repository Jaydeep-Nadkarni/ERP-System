import { useCallback, useEffect, useRef, useState } from 'react';
import { Sticker, useStickers } from '../../components/ui/Stickers';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Factory, Fingerprint, Lock, User } from 'lucide-react';
import { mayAutoPrompt, useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../services/api';
import { isCancelled, passkeyAvailable, passkeyError, passkeyStore } from '../../services/passkey';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input } from '../../components/ui/Field';

const schema = z.object({ username: z.string().min(1, 'Enter your username'), password: z.string().min(1, 'Enter your password'), remember: z.boolean().optional() });

export default function Login() {
  const { user, loading, login, loginWithFingerprint } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const cute = useStickers();
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema), defaultValues: { remember: true } });
  const [known, setKnown] = useState(null); // who uses fingerprint sign-in on this browser
  const [scanning, setScanning] = useState(false);
  const asked = useRef(false);

  const land = useCallback((u) => {
    let landing = '/';
    try { landing = u?.preferences?.landing || JSON.parse(localStorage.getItem('erp.prefs') || '{}').landing || '/'; } catch { /* default */ }
    navigate(loc.state?.from && loc.state.from !== '/' ? loc.state.from : landing, { replace: true });
  }, [loc.state, navigate]);

  const scan = useCallback(async (auto) => {
    setError('');
    setScanning(true);
    try {
      land(await loginWithFingerprint());
    } catch (e) {
      if (!(auto && isCancelled(e))) setError(passkeyError(e));
      setKnown(passkeyStore.get());
    }
    setScanning(false);
  }, [land, loginWithFingerprint]);

  // Session expired on a browser with fingerprint sign-in: ask for it right away.
  useEffect(() => {
    if (loading || user || asked.current || !passkeyStore.get()) return;
    asked.current = true;
    passkeyAvailable().then((ok) => {
      if (!ok) return;
      setKnown(passkeyStore.get());
      if (mayAutoPrompt() && document.hasFocus()) scan(true);
    });
  }, [loading, user, scan]);

  if (user) return <Navigate to={loc.state?.from || '/'} replace />;

  const onSubmit = async (v) => {
    setError('');
    try {
      land(await login(v.username.trim().toLowerCase(), v.password, v.remember));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-[var(--sidebar)] p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-molten-500/20 blur-3xl" />
        <div className="absolute -bottom-32 left-10 size-96 rounded-full bg-brand-500/20 blur-3xl" />
        {cute && (
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <Sticker name="bunny" size={110} rotate={-8} motion="wiggle" className="absolute right-12 top-20" />
            <Sticker name="butterfly" size={70} rotate={12} motion="float" className="absolute right-48 top-10" />
            <Sticker name="heart" size={44} rotate={-12} motion="float" className="absolute right-20 top-56" style={{ animationDelay: '1s' }} />
            <Sticker name="sparkle" size={36} motion="float" className="absolute left-1/2 top-40" style={{ animationDelay: '0.5s' }} />
            <Sticker name="strawberry" size={54} rotate={14} motion="float" className="absolute bottom-24 right-16" style={{ animationDelay: '1.4s' }} />
            <Sticker name="flower" size={48} rotate={-10} motion="wiggle" className="absolute bottom-10 right-44" />
          </div>
        )}
        <div className="relative"><img src="/logo-light.png" alt="Mangesh Alloys" className="h-16 w-auto" /><div className="mt-2 text-xs uppercase tracking-[0.16em] text-brand-300">Foundry ERP</div></div>
        <div className="relative mt-auto max-w-md">
          <Factory className="mb-6 size-10 text-molten-400" />
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">One platform for melting, moulding, quality, dispatch and stores.</h1>
          <p className="mt-4 text-sm leading-relaxed text-brand-200">Every heat, inward, casting and dispatch batch recorded once — and every department sees the same numbers.</p>
          <div className="mt-10 grid grid-cols-3 gap-4 text-xs text-brand-200">
            {['Stock ledger', 'PO batch tracking', 'SQPDCM board'].map((t) => <div key={t} className="rounded-lg bg-white/5 px-3 py-2 ring-1 ring-white/10">{t}</div>)}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={handleSubmit(onSubmit)} className="w-full max-w-sm">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Use the account provided by your administrator.</p>
          {known && (
            <div className="mt-6">
              <button type="button" onClick={() => scan(false)} disabled={scanning}
                className="flex w-full items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3 text-left outline-none transition hover:border-brand-400 focus-visible:ring-3 focus-visible:ring-brand-500/30 disabled:opacity-60 dark:border-brand-800 dark:bg-brand-950/50">
                <Fingerprint className={`size-9 shrink-0 text-brand-600 dark:text-brand-400 ${scanning ? 'animate-pulse' : ''}`} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">{scanning ? 'Waiting for your fingerprint…' : 'Sign in with fingerprint'}</span>
                  <span className="block truncate text-xs text-slate-500">{known.fullName || known.username}</span>
                </span>
              </button>
              <div className="mt-5 flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />or use your password<span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" /></div>
            </div>
          )}
          <div className={`${known ? 'mt-5' : 'mt-8'} space-y-4`}>
            <Field label="Username" error={errors.username?.message} htmlFor="username">
              <div className="relative"><User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><Input id="username" autoFocus autoComplete="username" className="h-10 pl-9" invalid={!!errors.username} {...register('username')} /></div>
            </Field>
            <Field label="Password" error={errors.password?.message} htmlFor="password">
              <div className="relative"><Lock className="pointer-events-none absolute left-3 z-10 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><Input id="password" type="password" autoComplete="current-password" className="h-10 pl-9 pr-10" invalid={!!errors.password} {...register('password')} /></div>
            </Field>
            <Checkbox label="Keep me signed in on this computer" {...register('remember')} />
            {error && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">{error}</div>}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting}>Sign in</Button>
          </div>
          <p className="mt-8 text-xs text-slate-400">Access is logged. Contact IT if you cannot sign in.</p>
        </form>
      </div>
    </div>
  );
}
