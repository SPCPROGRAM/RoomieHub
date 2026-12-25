import { LayoutGrid } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Toggle } from '@/components/ui/Field';
import { features } from '@/config/features';
import type { Modules } from '@/domain/modules';
import type { Household } from '@/hooks/useHousehold';

/**
 * Ajustes → Módulos (v0.7): Finances and Groceries for the whole apartment. Owner and admins switch
 * them; everyone sees the change at once. Switching off hides, it never deletes.
 */
export function ModulesCard({ h }: { h: Household }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const available = (['finances', 'shopping'] as const).filter((m) => features[m]);
  if (available.length === 0) return null;

  const change = async (module: keyof Modules, on: boolean) => {
    const name = t(`settings.modules.${module}.name`);
    const ok = await confirm({
      title: t(on ? 'settings.modules.enableTitle' : 'settings.modules.disableTitle', { name }),
      message: t(on ? `settings.modules.${module}.enableInfo` : 'settings.modules.disableInfo', { name }),
      confirmLabel: t(on ? 'settings.modules.enable' : 'settings.modules.disable'),
    });
    if (!ok) return;
    await h.run((repo) => repo.setApartmentModules(h.snap.apartment.id, { [module]: on }), {
      success: t(on ? 'settings.modules.enabled' : 'settings.modules.disabled', { name }),
    });
  };

  return (
    <Card>
      <CardHeader title={t('settings.modules.title')} subtitle={t('settings.modules.subtitle')} icon={<LayoutGrid className="h-4.5 w-4.5" />} />
      <CardBody className="space-y-5">
        {available.map((m) => (
          <Toggle
            key={m}
            checked={h.modules[m]}
            onChange={(v) => void change(m, v)}
            disabled={!h.isAdmin || !h.canWrite}
            label={t(`settings.modules.${m}.name`)}
            description={t(`settings.modules.${m}.description`)}
          />
        ))}
        {!h.isAdmin && <p className="text-xs text-muted">{t('settings.modules.adminOnly')}</p>}
      </CardBody>
    </Card>
  );
}
