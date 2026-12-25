import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Home, KeyRound, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Logo } from '@/components/brand/Logo';
import { LanguageSwitch, ThemeSwitch } from '@/components/layout/PreferenceControls';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Field, Input, Select } from '@/components/ui/Field';
import { STARTER_CHORES, starterChoreInputs, type StarterChoreKey } from '@/domain/choreTemplates';
import { apartmentSchema, type ApartmentValues } from '@/domain/schemas';
import type { UUID } from '@/domain/types';
import { useApartment } from '@/providers/ApartmentProvider';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { toErrorCode } from '@/services/errors';
import { JoinForm } from './JoinForm';

export function OnboardingPage() {
  const { t } = useTranslation();
  const { repo, signOut, profile } = useAuth();
  const { reloadApartments, selectApartment, apartments } = useApartment();
  const toast = useToast();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  // v0.7: typical chores (Cocina, Baños, Basura) so a new apartment does not start from zero
  const [starter, setStarter] = useState<Set<StarterChoreKey>>(() => new Set(STARTER_CHORES));
  const { register, handleSubmit, formState } = useForm<ApartmentValues>({ resolver: zodResolver(apartmentSchema), defaultValues: { name: '', currency: 'COP' } });

  const enter = async (id: UUID, message: string) => {
    await reloadApartments();
    selectApartment(id);
    toast.success(message);
    navigate('/', { replace: true });
  };

  const onCreate = handleSubmit(async (v) => {
    setError(null);
    try {
      const id = await repo.createApartment(v.name.trim(), v.currency);
      try {
        // created before entering: the first load of the apartment generates this week's turns
        for (const input of starterChoreInputs([...starter], (k) => ({ title: t(`onboarding.starter.${k}.title`), description: t(`onboarding.starter.${k}.description`) }))) {
          await repo.createChore(id, input);
        }
      } catch {
        toast.error(t('onboarding.starterFailed'));
      }
      await enter(id, t('onboarding.created'));
    } catch (e) {
      setError(t(`errors.${toErrorCode(e)}`, { defaultValue: t('errors.generic') }));
    }
  });

  return (
    <div className="min-h-dvh px-5 py-6 sm:px-10">
      <div className="mx-auto flex max-w-4xl items-center justify-between">
        <Logo />
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          <ThemeSwitch className="hidden sm:inline-flex" />
          <Button variant="ghost" size="icon" onClick={() => void signOut()} aria-label={t('nav.signOut')} title={t('nav.signOut')}>
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="mx-auto mt-12 max-w-4xl">
        <h1 className="text-3xl font-semibold tracking-tight">{profile ? t('onboarding.greeting', { name: profile.display_name }) : t('onboarding.title')}</h1>
        <p className="mt-2 text-muted">{t('onboarding.subtitle')}</p>
        {apartments.length > 0 && (
          <Button variant="ghost" className="mt-3 -ml-3" onClick={() => navigate('/')}>
            {t('common.back')}
          </Button>
        )}
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader icon={<Home className="h-4.5 w-4.5" />} title={t('onboarding.createTitle')} subtitle={t('onboarding.createDescription')} />
            <CardBody>
              <form onSubmit={onCreate} noValidate className="space-y-4">
                {error && <Alert tone="danger">{error}</Alert>}
                <Field label={t('onboarding.apartmentName')} error={formState.errors.name?.message}>
                  {(p) => <Input {...p} placeholder={t('onboarding.apartmentNamePlaceholder')} {...register('name')} />}
                </Field>
                <Field label={t('onboarding.currency')} error={formState.errors.currency?.message}>
                  {(p) => (
                    <Select {...p} {...register('currency')}>
                      <option value="COP">COP — Peso colombiano</option>
                      <option value="USD">USD — US Dollar</option>
                      <option value="EUR">EUR — Euro</option>
                      <option value="MXN">MXN — Peso mexicano</option>
                    </Select>
                  )}
                </Field>
                <fieldset>
                  <legend className="text-sm font-medium">{t('onboarding.starterTitle')}</legend>
                  <p className="mb-2 text-xs text-muted">{t('onboarding.starterHint')}</p>
                  <ul className="space-y-1 rounded-xl border border-line p-2">
                    {STARTER_CHORES.map((k) => (
                      <li key={k}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-sunken">
                          <input
                            type="checkbox"
                            className="h-5 w-5 accent-(--accent)"
                            checked={starter.has(k)}
                            onChange={(e) => {
                              const next = new Set(starter);
                              if (e.target.checked) next.add(k);
                              else next.delete(k);
                              setStarter(next);
                            }}
                          />
                          <span className="min-w-0 flex-1 text-sm font-medium">{t(`onboarding.starter.${k}.title`)}</span>
                          <span className="text-xs text-muted">{t(`onboarding.starter.${k}.when`)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
                <Button type="submit" block loading={formState.isSubmitting}>
                  {t('common.create')}
                </Button>
              </form>
            </CardBody>
          </Card>
          <Card>
            <CardHeader icon={<KeyRound className="h-4.5 w-4.5" />} title={t('onboarding.joinTitle')} subtitle={t('onboarding.joinDescription')} />
            <CardBody>
              <JoinForm initialCode={sessionStorage.getItem('rh.pendingJoin') ?? ''} onJoined={(id) => void enter(id, t('onboarding.joined'))} />
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
