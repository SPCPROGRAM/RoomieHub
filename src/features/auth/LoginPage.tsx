import { useState, type FormEvent } from 'react';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input } from '@/components/ui/Field';
import { env } from '@/config/env';
import { useAuth } from '@/providers/AuthProvider';
import { toErrorCode } from '@/services/errors';
import { AuthLayout } from './AuthLayout';
import { DemoEntry } from './DemoEntry';

// Plain validation on /login avoids downloading react-hook-form + zod (~37 KB gzip) and the
// Supabase SDK (~56 KB gzip) before the sign-in screen can paint (see docs/QUALITY.md).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginPage() {
  const { t } = useTranslation();
  const { repo } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const nextErrors: { email?: string; password?: string } = {};
    if (!EMAIL_RE.test(trimmedEmail)) nextErrors.email = 'validation.email';
    if (password.length === 0) nextErrors.password = 'validation.required';
    setFieldErrors(nextErrors);
    if (nextErrors.email || nextErrors.password) return;

    setError(null);
    setSubmitting(true);
    try {
      // the login form always talks to the real backend, even if a demo session was active before
      const target =
        repo.mode === 'supabase'
          ? repo
          : new (await import('@/services/supabaseRepository')).SupabaseRepository();
      await target.signIn(trimmedEmail, password);
      if (repo.mode !== 'supabase') {
        localStorage.removeItem('rh.mode');
        window.location.assign('/');
      }
    } catch (err) {
      setError(t(`errors.${toErrorCode(err)}`, { defaultValue: t('errors.generic') }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.loginTitle')}
      subtitle={t('auth.loginSubtitle')}
      footer={
        env.supabaseConfigured && (
          <>
            {t('auth.noAccount')}{' '}
            <Link to="/register" className="font-semibold text-brand-700 hover:underline dark:text-brand-300">
              {t('auth.register')}
            </Link>
          </>
        )
      }
    >
      {!env.supabaseConfigured ? (
        <div className="space-y-4">
          <Alert tone="info" icon={<Info className="h-4 w-4" />}>
            {t('auth.notConfigured')}
          </Alert>
          <DemoEntry />
        </div>
      ) : (
        <>
          <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
            {error && <Alert tone="danger">{error}</Alert>}
            <Field label={t('auth.email')} error={fieldErrors.email}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(ev) => {
                    setEmail(ev.target.value);
                    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                />
              )}
            </Field>
            <Field label={t('auth.password')} error={fieldErrors.password}>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(ev) => {
                    setPassword(ev.target.value);
                    if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
                  }}
                />
              )}
            </Field>
            <div className="flex justify-end">
              <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">
                {t('auth.forgot')}
              </Link>
            </div>
            <Button type="submit" size="lg" block loading={submitting}>
              {t('auth.login')}
            </Button>
          </form>
          {env.demoEnabled && (
            <>
              <div className="my-6 flex items-center gap-3 text-xs uppercase tracking-wider text-subtle">
                <span className="h-px flex-1 bg-line" />
                {t('auth.or')}
                <span className="h-px flex-1 bg-line" />
              </div>
              <DemoEntry />
            </>
          )}
        </>
      )}
    </AuthLayout>
  );
}
