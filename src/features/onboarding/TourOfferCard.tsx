import { Compass, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useOnboarding } from './onboardingContext';

/** Shown once to people who already used RoomieHub: the guide is offered, never forced. */
export function TourOfferCard() {
  const { t } = useTranslation();
  const { showCard, start, dismiss } = useOnboarding();
  if (!showCard) return null;
  return (
    <Card className="flex items-start gap-3 p-4" data-section="home">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-(--accent-soft) text-(--accent-ink)" aria-hidden>
        <Compass className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-md font-semibold">{t('tour.offer.title')}</p>
        <p className="text-sm text-muted">{t('tour.offer.body')}</p>
        <Button size="sm" className="mt-3" onClick={start}>
          {t('tour.offer.start')}
        </Button>
      </div>
      <Button variant="ghost" size="icon" className="-mr-1 -mt-1 h-9 w-9 touch:h-11 touch:w-11" onClick={dismiss} aria-label={t('tour.offer.dismiss')}>
        <X className="h-4 w-4" />
      </Button>
    </Card>
  );
}
