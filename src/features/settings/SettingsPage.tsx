import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Building2,
  ChevronRight,
  Crown,
  Home,
  Info,
  KeyRound,
  LifeBuoy,
  LogOut,
  Palette,
  Repeat,
  ShieldCheck,
  ShieldOff,
  Tags,
  Trash2,
  UserMinus,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { APP_VERSION } from '@/config/changelog';
import { PageHeader } from '@/components/layout/PageHeader';
import { LanguageSwitch, ThemeSwitch } from '@/components/layout/PreferenceControls';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Field, Input, Select, Toggle } from '@/components/ui/Field';
import { startOfWeek, todayISO } from '@/domain/dates';
import { computeBalances } from '@/domain/money';
import { apartmentSchema, passwordSchema, profileSchema, type ApartmentValues, type ProfileValues } from '@/domain/schemas';
import type { PaletteColor } from '@/domain/types';
import { AwayCard } from '@/features/chores/AwayCard';
import { RotationPanel } from '@/features/chores/RotationPanel';
import { useHousehold } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { haptic, hapticsEnabled, setHapticsEnabled } from '@/lib/haptics';
import { useApartment } from '@/providers/ApartmentProvider';
import { useAuth } from '@/providers/AuthProvider';
import { CategoriesCard, ColorPicker } from './CategoriesCard';
import { HelpCard } from './HelpCard';
import { InvitesCard } from './InvitesCard';
import { ModulesCard } from './ModulesCard';
import { NotificationsCard } from './NotificationsCard';

type SettingsSection = 'members' | 'rotation' | 'categories' | 'notifications' | 'profile' | 'help' | 'danger';
const VALID_SECTIONS = new Set<SettingsSection>(['members', 'rotation', 'categories', 'notifications', 'profile', 'help', 'danger']);

/** v0.7: short vibrations when marking things done (Android); remembered on this phone. */
function VibrationToggle() {
  const { t } = useTranslation();
  const [on, setOn] = useState(hapticsEnabled);
  return (
    <Toggle
      checked={on}
      label={t('settings.vibration')}
      description={t('settings.vibrationHint')}
      onChange={(v) => {
        setOn(v);
        setHapticsEnabled(v);
        if (v) haptic('success');
      }}
    />
  );
}

function ProfileCard() {
  const { t } = useTranslation();
  const h = useHousehold();
  const { profile, refreshProfile, repo } = useAuth();
  const { register, handleSubmit, reset, setValue, watch, formState } = useForm<ProfileValues>({ resolver: zodResolver(profileSchema) });
  useEffect(() => {
    if (profile) reset({ displayName: profile.display_name, avatarColor: profile.avatar_color });
  }, [profile, reset]);
  const color = watch('avatarColor');
  const name = watch('displayName');

  const onSubmit = handleSubmit(async (v) => {
    const r = await h.run((r2) => r2.updateProfile(h.userId, { display_name: v.displayName.trim(), avatar_color: v.avatarColor as PaletteColor }), { success: t('settings.profileSaved') });
    if (r.ok) await refreshProfile();
  });

  return (
    <Card>
      <CardHeader title={t('settings.profile')} icon={<UserRound className="h-4.5 w-4.5" />} />
      <CardBody>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="flex items-center gap-4">
            <Avatar name={name || '?'} color={color} size="lg" />
            <div className="min-w-0 text-sm text-muted">{repo.mode === 'supabase' ? '' : t('settings.modeDemo')}</div>
          </div>
          <Field label={t('auth.displayName')} error={formState.errors.displayName?.message}>
            {(p) => <Input {...p} {...register('displayName')} />}
          </Field>
          <Field label={t('settings.avatarColor')}>
            {() => <ColorPicker value={color ?? 'teal'} onChange={(c) => setValue('avatarColor', c, { shouldDirty: true })} label={t('settings.avatarColor')} />}
          </Field>
          <Button type="submit" loading={formState.isSubmitting} disabled={!h.canWrite}>
            {t('common.save')}
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}

/** Household sizes offered (the database allows 1–20). */
const MEMBER_LIMITS = Array.from({ length: 19 }, (_, i) => i + 2);

function ApartmentCard() {
  const { t } = useTranslation();
  const h = useHousehold();
  const { reloadApartments } = useApartment();
  const { register, handleSubmit, reset, formState } = useForm<ApartmentValues>({ resolver: zodResolver(apartmentSchema) });
  useEffect(() => {
    reset({ name: h.snap.apartment.name, currency: h.snap.apartment.currency });
  }, [h.snap.apartment, reset]);
  const [maxMembers, setMaxMembers] = useState(String(h.snap.apartment.max_members));

  const onSubmit = handleSubmit(async (v) => {
    const r = await h.run((repo) => repo.updateApartment(h.snap.apartment.id, { name: v.name.trim(), currency: v.currency, max_members: Math.max(Number(maxMembers), h.activeMembers.length) }), { success: t('settings.apartmentSaved') });
    if (r.ok) await reloadApartments();
  });

  return (
    <Card>
      <CardHeader title={t('settings.apartment')} icon={<Building2 className="h-4.5 w-4.5" />} />
      <CardBody>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field label={t('onboarding.apartmentName')} error={formState.errors.name?.message}>
            {(p) => <Input {...p} disabled={!h.isOwner} {...register('name')} />}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('onboarding.currency')} error={formState.errors.currency?.message}>
              {(p) => (
                <Select {...p} disabled={!h.isOwner} {...register('currency')}>
                  {['COP', 'USD', 'EUR', 'MXN'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('settings.maxMembers')}>
              {(p) => (
                <Select {...p} disabled={!h.isOwner} value={maxMembers} onChange={(e) => setMaxMembers(e.target.value)}>
                  {MEMBER_LIMITS.map((n) => (
                    <option key={n} value={n} disabled={n < h.activeMembers.length}>
                      {n}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          {h.isOwner && (
            <Button type="submit" loading={formState.isSubmitting} disabled={!h.canWrite}>
              {t('common.save')}
            </Button>
          )}
        </form>
      </CardBody>
    </Card>
  );
}

function MembersCard() {
  const { t } = useTranslation();
  const h = useHousehold();
  const confirm = useConfirm();
  return (
    <Card>
      <CardHeader title={t('settings.members')} subtitle={`${h.activeMembers.length} ${t('common.of')} ${h.snap.apartment.max_members}`} icon={<Users className="h-4.5 w-4.5" />} />
      <CardBody>
        <ul className="space-y-2">
          {h.activeMembers.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
              <Avatar name={m.profile.display_name} color={m.profile.avatar_color} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.profile.display_name}</span>
                <span className="text-xs text-muted">{m.user_id === h.userId ? t('common.you') : ''}</span>
              </span>
              <Badge
                tone={m.role === 'owner' ? 'brand' : m.role === 'admin' ? 'violet' : 'neutral'}
                icon={m.role === 'owner' ? <Crown className="h-3 w-3" /> : m.role === 'admin' ? <ShieldCheck className="h-3 w-3" /> : undefined}
              >
                {m.role === 'owner' ? t('settings.owner') : m.role === 'admin' ? t('settings.adminRole') : t('settings.memberRole')}
              </Badge>
              {h.isOwner && m.user_id !== h.userId && (
                <div className="flex gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title={m.role === 'admin' ? t('settings.removeAdmin') : t('settings.makeAdmin')}
                    aria-label={m.role === 'admin' ? t('settings.removeAdmin') : t('settings.makeAdmin')}
                    disabled={!h.canWrite}
                    onClick={() => {
                      const role = m.role === 'admin' ? 'member' : 'admin';
                      const name = m.profile.display_name;
                      void h.run((repo) => repo.setMemberRole(h.snap.apartment.id, m.user_id, role), {
                        success: role === 'admin' ? t('settings.adminMade', { name }) : t('settings.adminRemoved', { name }),
                      });
                    }}
                  >
                    {m.role === 'admin' ? <ShieldOff className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title={t('settings.makeOwner')}
                    aria-label={t('settings.makeOwner')}
                    disabled={!h.canWrite}
                    onClick={async () => {
                      if (await confirm({ title: t('settings.makeOwner'), message: t('settings.makeOwnerConfirm', { name: m.profile.display_name }) })) {
                        await h.run((repo) => repo.transferOwnership(h.snap.apartment.id, m.user_id));
                      }
                    }}
                  >
                    <Crown className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 hover:text-rose-600"
                    title={t('settings.remove')}
                    aria-label={t('settings.remove')}
                    disabled={!h.canWrite}
                    onClick={async () => {
                      if (await confirm({ title: t('settings.remove'), message: t('settings.removeConfirm', { name: m.profile.display_name }), danger: true })) {
                        await h.run((repo) => repo.removeMember(h.snap.apartment.id, m.user_id));
                      }
                    }}
                  >
                    <UserMinus className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {h.activeMembers.length > 2 && <p className="mt-3 text-xs text-muted">{t('settings.rolesHint')}</p>}
      </CardBody>
    </Card>
  );
}

function SecurityCard() {
  const { t } = useTranslation();
  const h = useHousehold();
  const { signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);

  const changePassword = async () => {
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) return setPwError(parsed.error.issues[0]?.message ?? 'validation.required');
    setPwError(null);
    const r = await h.run((repo) => repo.updatePassword(password), { success: t('settings.passwordChanged') });
    if (r.ok) setPassword('');
  };

  return (
    <Card>
      <CardHeader title={t('settings.account')} icon={<KeyRound className="h-4.5 w-4.5" />} />
      <CardBody className="space-y-4">
        {h.mode === 'supabase' && (
          <div className="space-y-2">
            <Field label={t('settings.changePassword')} hint={t('auth.passwordHint')} error={pwError ?? undefined}>
              {(p) => <Input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            </Field>
            <Button variant="secondary" size="sm" disabled={!password || !h.canWrite} onClick={() => void changePassword()}>
              {t('common.save')}
            </Button>
          </div>
        )}
        <Button variant="secondary" icon={<LogOut className="h-4 w-4" />} onClick={() => void signOut()}>
          {t('nav.signOut')}
        </Button>
      </CardBody>
    </Card>
  );
}

function DangerZoneCard() {
  const { t } = useTranslation();
  const h = useHousehold();
  const { reloadApartments } = useApartment();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const leave = async () => {
    if (!(await confirm({ title: t('settings.leave'), message: t('settings.leaveConfirm'), danger: true, confirmLabel: t('settings.leave') }))) return;
    const r = await h.run((repo) => repo.leaveApartment(h.snap.apartment.id));
    if (r.ok) {
      await reloadApartments();
      navigate('/onboarding');
    }
  };

  const destroy = async () => {
    const ok = await confirm({ title: t('settings.deleteApartment'), message: t('settings.deleteApartmentConfirm'), danger: true, confirmLabel: t('common.delete'), typeToConfirm: h.snap.apartment.name });
    if (!ok) return;
    const r = await h.run((repo) => repo.deleteApartment(h.snap.apartment.id));
    if (r.ok) {
      await reloadApartments();
      navigate('/onboarding');
    }
  };

  return (
    <Card className="border-terra-200 dark:border-terra-500/30">
      <CardHeader title={t('settings.dangerZone')} subtitle={t('settings.hub.dangerSub')} icon={<AlertCircle className="h-4.5 w-4.5 text-terra-600 dark:text-terra-300" />} />
      <CardBody className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={!h.canWrite} onClick={() => void leave()}>
          {t('settings.leave')}
        </Button>
        {h.isOwner && (
          <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void destroy()}>
            {t('settings.deleteApartment')}
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

function MenuRow({
  icon,
  iconClassName,
  title,
  subtitle,
  danger,
  onClick,
}: {
  icon: ReactNode;
  iconClassName?: string;
  title: string;
  subtitle: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'pressable flex min-h-14 w-full items-center gap-3.5 rounded-2xl border bg-surface px-4 py-3 text-left transition-colors hover:bg-sunken/70',
        danger ? 'border-terra-200/80 dark:border-terra-500/30' : 'border-line',
      )}
    >
      <span
        className={cn(
          'grid h-10 w-10 shrink-0 place-items-center rounded-xl',
          danger ? 'bg-terra-100 text-terra-700 dark:bg-terra-500/15 dark:text-terra-300' : (iconClassName ?? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'),
        )}
        aria-hidden
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-sm font-semibold', danger ? 'text-terra-700 dark:text-terra-300' : 'text-ink')}>{title}</span>
        <span className="block truncate text-xs text-muted">{subtitle}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
    </button>
  );
}

function SectionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">{label}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  const { t } = useTranslation();
  const h = useHousehold();
  const [params, setParams] = useSearchParams();
  const rawSection = params.get('section') as SettingsSection | null;
  const section: SettingsSection | null = rawSection && VALID_SECTIONS.has(rawSection) ? rawSection : null;

  const openSection = (next: SettingsSection | null) =>
    setParams(
      (p) => {
        if (next) p.set('section', next);
        else p.delete('section');
        return p;
      },
      { replace: false },
    );

  const memberNames = useMemo(
    () =>
      h.orderedMembers
        .map((m) => (m.user_id === h.userId ? t('common.you') : m.profile.display_name.replace(/\s*\(.*\)$/, '').split(' ')[0]))
        .join(', '),
    [h.orderedMembers, h.userId, t],
  );
  const myFirstName = h.me?.profile.display_name.replace(/\s*\(.*\)$/, '').split(' ')[0] ?? '';
  const activeChoresCount = h.snap.chores.filter((c) => c.archived_at === null && c.active).length;
  const myBalance = useMemo(() => {
    if (!h.modules.finances) return 0;
    const balances = computeBalances(h.snap.members.map((m) => m.user_id), h.snap.expenses, h.snap.shares, h.snap.settlements);
    return balances.get(h.userId) ?? 0;
  }, [h.modules.finances, h.snap.members, h.snap.expenses, h.snap.shares, h.snap.settlements, h.userId]);
  const currentWeek = startOfWeek(todayISO(new Date(), h.tz));

  if (section) {
    const titles: Record<SettingsSection, string> = {
      members: t('settings.hub.membersTitle'),
      rotation: t('settings.hub.rotationTitle'),
      categories: t('settings.hub.categoriesTitle'),
      notifications: t('settings.hub.notificationsTitle'),
      profile: t('settings.hub.profileTitle'),
      help: t('settings.hub.helpTitle'),
      danger: t('settings.dangerZone'),
    };
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openSection(null)}
            aria-label={t('common.back')}
            className="pressable grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-surface text-ink hover:bg-sunken"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h1 className="min-w-0 truncate text-2xl font-bold tracking-tight text-ink">{titles[section]}</h1>
        </div>

        {section === 'members' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-5">
              <MembersCard />
              <InvitesCard h={h} />
            </div>
            <div className="space-y-5">
              <ApartmentCard />
            </div>
          </div>
        )}

        {section === 'rotation' && (
          <div className="space-y-5">
            <AwayCard h={h} />
            <RotationPanel h={h} viewedWeek={currentWeek} />
          </div>
        )}

        {section === 'categories' && <CategoriesCard h={h} />}

        {section === 'notifications' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <NotificationsCard h={h} />
            <Card>
              <CardHeader title={t('settings.preferences')} icon={<Palette className="h-4.5 w-4.5" />} />
              <CardBody className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">{t('theme.label')}</span>
                  <ThemeSwitch />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">{t('language.label')}</span>
                  <LanguageSwitch />
                </div>
                <VibrationToggle />
              </CardBody>
            </Card>
          </div>
        )}

        {section === 'profile' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <ProfileCard />
            <SecurityCard />
          </div>
        )}

        {section === 'help' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <HelpCard />
            <Link to="/about" className="block self-start">
              <Card className="flex items-center gap-3 p-4 transition-colors hover:border-brand-300">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                  <Info className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-md font-semibold">{t('about.title')}</span>
                  <span className="text-xs text-muted">
                    {t('about.version', { version: APP_VERSION })} · {t('about.whatsNew')}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-subtle" aria-hidden />
              </Card>
            </Link>
          </div>
        )}

        {section === 'danger' && <DangerZoneCard />}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title={t('settings.title')} />

      {/* Top Summary Card */}
      <Card className="p-4 sm:p-5">
        <div className="flex items-center gap-3.5">
          {h.me && <Avatar name={h.me.profile.display_name} color={h.me.profile.avatar_color} size="lg" />}
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-bold tracking-tight text-ink">
              {myFirstName} · {h.snap.apartment.name}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted">{t('settings.hub.householdLine', { names: memberNames })}</p>
          </div>
        </div>
        <div className="mt-3.5 flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-1 text-xs font-medium text-ink">
            <Users className="h-3.5 w-3.5 text-brand-600 dark:text-brand-300" aria-hidden />
            {t('settings.hub.membersBadge', { count: h.activeMembers.length })}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
            <Repeat className="h-3.5 w-3.5" aria-hidden />
            {t('settings.hub.choresBadge', { count: activeChoresCount })}
          </span>
          {h.modules.finances && (
            <span
              className={cn(
                'tabular inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
                myBalance < 0
                  ? 'bg-terra-100 text-terra-700 dark:bg-terra-500/15 dark:text-terra-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
              )}
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden />
              {myBalance > 0
                ? t('dashboard.owedAmount', { amount: h.money(myBalance) })
                : myBalance < 0
                  ? t('dashboard.oweAmount', { amount: h.money(Math.abs(myBalance)) })
                  : t('settings.hub.accountsOk')}
            </span>
          )}
        </div>
      </Card>

      {/* Grouped Settings Menu */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <SectionGroup label={t('settings.hub.sectionTeam')}>
            <MenuRow
              icon={<Home className="h-5 w-5" />}
              iconClassName="bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
              title={t('settings.hub.membersTitle')}
              subtitle={t('settings.hub.membersSub', { names: memberNames })}
              onClick={() => openSection('members')}
            />
          </SectionGroup>

          <SectionGroup label={t('settings.hub.sectionTurns')}>
            <MenuRow
              icon={<Repeat className="h-5 w-5" />}
              iconClassName="bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
              title={t('settings.hub.rotationTitle')}
              subtitle={t('settings.hub.rotationSub')}
              onClick={() => openSection('rotation')}
            />
          </SectionGroup>

          <SectionGroup label={t('settings.hub.sectionMoney')}>
            <ModulesCard h={h} />
            <MenuRow
              icon={<Tags className="h-5 w-5" />}
              iconClassName="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
              title={t('settings.hub.categoriesTitle')}
              subtitle={t('settings.hub.categoriesSub')}
              onClick={() => openSection('categories')}
            />
          </SectionGroup>
        </div>

        <div className="space-y-5">
          <SectionGroup label={t('settings.hub.sectionAlerts')}>
            <MenuRow
              icon={<Bell className="h-5 w-5" />}
              iconClassName="bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
              title={t('settings.hub.notificationsTitle')}
              subtitle={t('settings.hub.notificationsSub')}
              onClick={() => openSection('notifications')}
            />
          </SectionGroup>

          <SectionGroup label={t('settings.hub.sectionAccount')}>
            <MenuRow
              icon={<UserRound className="h-5 w-5" />}
              iconClassName="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"
              title={t('settings.hub.profileTitle')}
              subtitle={t('settings.hub.profileSub')}
              onClick={() => openSection('profile')}
            />
            <MenuRow
              icon={<LifeBuoy className="h-5 w-5" />}
              iconClassName="bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300"
              title={t('settings.hub.helpTitle')}
              subtitle={t('settings.hub.helpSub', { version: APP_VERSION })}
              onClick={() => openSection('help')}
            />
            <MenuRow
              icon={<AlertCircle className="h-5 w-5" />}
              title={t('settings.dangerZone')}
              subtitle={t('settings.hub.dangerSub')}
              danger
              onClick={() => openSection('danger')}
            />
          </SectionGroup>
        </div>
      </div>
    </div>
  );
}
