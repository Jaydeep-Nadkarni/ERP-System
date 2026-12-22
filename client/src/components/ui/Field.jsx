import { forwardRef, useState } from 'react';
import clsx from 'clsx';
import { Eye, EyeOff, Lock, Sparkles } from 'lucide-react';
import { DatePicker } from './DatePicker';

/** Label + control + hint/error. `auto` marks values filled from master data. */
export function Field({ label, error, hint, required, auto, readOnly, className, children, htmlFor }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="label flex items-center gap-1">
          {label}
          {required && <span className="text-rose-500">*</span>}
          {auto && <span title="Filled automatically from master data" className="chip ml-auto bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300"><Sparkles className="size-3" />auto</span>}
          {readOnly && !auto && <Lock className="ml-auto size-3 text-slate-400" />}
        </label>
      )}
      {children}
      {error ? <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

/** Password box with an eye button to show / hide what was typed. */
const PasswordInput = forwardRef(function PasswordInput({ className, invalid, ...rest }, ref) {
  const [show, setShow] = useState(false);
  const Icon = show ? EyeOff : Eye;
  return (
    <div className="relative">
      <input ref={ref} {...rest} type={show ? 'text' : 'password'} className={clsx('input pr-10', invalid && 'input-invalid', className)} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'} aria-pressed={show}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-400 outline-none hover:text-slate-700 focus-visible:text-brand-600 dark:hover:text-slate-200">
        <Icon className="size-4" />
      </button>
    </div>
  );
});

export const Input = forwardRef(function Input({ className, invalid, readOnly, suffix, ...rest }, ref) {
  // Every date / month field in the app gets the calendar picker (typing still works: 16/12, t, y, ↑↓).
  if (rest.type === 'date' || rest.type === 'month') {
    const { type, value, onChange, min, max, disabled, required, placeholder, id, name, autoFocus, title } = rest;
    return <DatePicker mode={type} value={value} onChange={onChange} min={min} max={max} disabled={disabled} readOnly={readOnly} required={required}
      placeholder={placeholder} id={id} name={name} autoFocus={autoFocus} title={title} invalid={invalid} className={className} />;
  }
  if (rest.type === 'password') return <PasswordInput ref={ref} className={className} invalid={invalid} readOnly={readOnly} {...rest} />;
  if (suffix) {
    return (
      <div className="relative">
        <input ref={ref} readOnly={readOnly} className={clsx('input pr-12', invalid && 'input-invalid', readOnly && 'input-readonly', className)} {...rest} />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-slate-400">{suffix}</span>
      </div>
    );
  }
  return <input ref={ref} readOnly={readOnly} className={clsx('input', invalid && 'input-invalid', readOnly && 'input-readonly', className)} {...rest} />;
});

export const Textarea = forwardRef(function Textarea({ className, invalid, rows = 3, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={clsx('input h-auto py-2', invalid && 'input-invalid', className)} {...rest} />;
});

export const Select = forwardRef(function Select({ className, invalid, options = [], placeholder, ...rest }, ref) {
  return (
    <select ref={ref} className={clsx('input pr-8', invalid && 'input-invalid', className)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  );
});

export const Checkbox = forwardRef(function Checkbox({ label, className, ...rest }, ref) {
  return (
    <label className={clsx('inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300', className)}>
      <input ref={ref} type="checkbox" className="size-4 rounded border-slate-300 text-brand-600 accent-brand-700" {...rest} />
      {label}
    </label>
  );
});

/** Read-only value display used for auto-filled master information. */
export function ReadValue({ label, value, mono, className }) {
  return (
    <div className={className}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={clsx('mt-0.5 text-sm font-medium text-slate-900 dark:text-slate-100', mono && 'tabular')}>{value ?? '—'}</div>
    </div>
  );
}
