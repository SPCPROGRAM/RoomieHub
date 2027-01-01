import { ChevronDown, Compass, LifeBuoy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { useOnboarding } from '@/features/onboarding/onboardingContext';

const FAQ = ['rotation', 'offline', 'invite', 'notifications', 'install'] as const;

/** Ajustes → Ayuda: replay the quick guide and a few short answers. */
export function HelpCard() {
  const { t } = useTranslation();
  const { start } = useOnboarding();
  return (
    <Card>
      <CardHeader title={t('help.title')} icon={<LifeBuoy className="h-4.5 w-4.5" />} />
      <CardBody className="space-y-4">
        <Button variant="soft" icon={<Compass className="h-4 w-4" />} onClick={start} block>
          {t('help.replay')}
        </Button>
        <div>
          <h3 className="text-sm font-semibold">{t('help.faqTitle')}</h3>
          <ul className="mt-2 divide-y divide-line">
            {FAQ.map((q) => (
              <li key={q}>
                <details className="group py-1">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                    {t(`help.faq.${q}.q`)}
                    <ChevronDown className="h-4 w-4 shrink-0 text-subtle motion-safe:transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <p className="pb-3 text-sm leading-relaxed text-muted">{t(`help.faq.${q}.a`)}</p>
                </details>
              </li>
            ))}
          </ul>
        </div>
      </CardBody>
    </Card>
  );
}
