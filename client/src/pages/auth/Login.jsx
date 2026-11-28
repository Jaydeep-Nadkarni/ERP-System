import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Factory, Lock, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../services/api';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input } from '../../components/ui/Field';

const schema = z.object({ username: z.string().min(1, 'Enter your username'), password: z.string().min(1, 'Enter your password'), remember: z.boolean().optional() });

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema), defaultValues: { remember: true } });
  if (user) return <Navigate to={loc.state?.from || '/'} replace />;

  const onSubmit = async (v) => {
    setError('');
    try {
      await login(v.username.trim().toLowerCase(), v.password, v.remember);
      navigate(loc.state?.from || '/', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-molten-500/20 blur-3xl" />
        <div className="absolute -bottom-32 left-10 size-96 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/10 text-molten-400 ring-1 ring-white/15">
            <svg viewBox="0 0 32 32" className="size-6"><path d="M7 24V8l9 9 9-9v16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <div><div className="font-semibold">Mangesh Alloys</div><div className="text-xs uppercase tracking-[0.16em] text-brand-300">Foundry ERP</div></div>
        </div>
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
          <div className="mt-8 space-y-4">
            <Field label="Username" error={errors.username?.message} htmlFor="username">
              <div className="relative"><User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><Input id="username" autoFocus autoComplete="username" className="h-10 pl-9" invalid={!!errors.username} {...register('username')} /></div>
            </Field>
            <Field label="Password" error={errors.password?.message} htmlFor="password">
              <div className="relative"><Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><Input id="password" type="password" autoComplete="current-password" className="h-10 pl-9" invalid={!!errors.password} {...register('password')} /></div>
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
