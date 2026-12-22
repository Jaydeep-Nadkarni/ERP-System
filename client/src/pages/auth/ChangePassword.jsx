import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { post, errorMessage } from '../../services/api';
import { passkeyStore } from '../../services/passkey';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';

const schema = z.object({
  currentPassword: z.string().min(1, 'Required'),
  newPassword: z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a number'),
  confirm: z.string(),
}).refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function ChangePasswordForm({ onDone }) {
  const { refresh } = useAuth();
  const { register, handleSubmit, formState: { errors, isSubmitting }, reset } = useForm({ resolver: zodResolver(schema) });
  const submit = async (v) => {
    try {
      await post('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword, keepCredentialId: passkeyStore.get()?.id || undefined });
      toast.success('Password changed. Other sessions were signed out.');
      reset();
      await refresh();
      onDone?.();
    } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-3">
      <Field label="Current password" error={errors.currentPassword?.message}><Input type="password" autoComplete="current-password" {...register('currentPassword')} /></Field>
      <Field label="New password" error={errors.newPassword?.message} hint="At least 8 characters with letters and numbers"><Input type="password" autoComplete="new-password" {...register('newPassword')} /></Field>
      <Field label="Confirm new password" error={errors.confirm?.message}><Input type="password" autoComplete="new-password" {...register('confirm')} /></Field>
      <div className="flex justify-end pt-2"><Button type="submit" variant="primary" loading={isSubmitting}>Update password</Button></div>
    </form>
  );
}
