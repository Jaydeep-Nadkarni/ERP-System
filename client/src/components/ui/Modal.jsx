import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from './Button';
import { Field, Textarea } from './Field';

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', side = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  const width = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl', xl: 'max-w-6xl' }[size];
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={clsx('fixed inset-0 z-50 flex', side ? 'justify-end' : 'items-start justify-center overflow-y-auto p-4 sm:pt-[6vh]')}>
          <motion.div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={side ? { x: 40, opacity: 0 } : { y: 12, opacity: 0, scale: 0.99 }}
            animate={side ? { x: 0, opacity: 1 } : { y: 0, opacity: 1, scale: 1 }}
            exit={side ? { x: 40, opacity: 0 } : { y: 8, opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className={clsx('relative flex w-full flex-col bg-white shadow-2xl ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-slate-700', side ? `h-full ${width}` : `${width} max-h-[88vh] rounded-2xl`)}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
                {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
              </div>
              <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label="Close"><X className="size-4" /></button>
            </div>
            <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
            {footer && <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Confirmation with optional mandatory reason (reversals, closures, deletions). */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', danger, requireReason, reasonLabel = 'Reason', loading, children }) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (open) setReason(''); }, [open]);
  const blocked = requireReason && reason.trim().length < 3;
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={
      <>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} disabled={blocked} loading={loading} onClick={() => onConfirm(reason.trim())}>{confirmLabel}</Button>
      </>
    }>
      <div className="flex gap-3">
        {danger && <div className="h-fit rounded-full bg-rose-50 p-2 text-rose-600 dark:bg-rose-950/50"><AlertTriangle className="size-5" /></div>}
        <div className="min-w-0 flex-1 space-y-3">
          {message && <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>}
          {children}
          {requireReason && (
            <Field label={reasonLabel} required hint="Recorded in the audit trail">
              <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this needed?" />
            </Field>
          )}
        </div>
      </div>
    </Modal>
  );
}
