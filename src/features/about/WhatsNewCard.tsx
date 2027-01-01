import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CURRENT_RELEASE, RELEASE_KIND_PILL, releaseEntries } from '@/config/changelog';
import { shouldShowWhatsNew } from '@/domain/whatsNew';
import { useOnboarding } from '@/features/onboarding/onboardingContext';
import { cn } from '@/lib/cn';
import { useAuth } from '@/providers/AuthProvider';

export const SEEN_VERSION_KEY = 'rh.seenVersion';

const readSeen = () => {
  try {
    return localStorage.getItem(SEEN_VERSION_KEY);
  } catch {
    return null;
  }
};
const saveSeen = (version: string) => {
  try {
    localStorage.setItem(SEEN_VERSION_KEY, version);
  } catch {
    // private mode: the notice may show again, nothing breaks
  }
};

/** Home screen (v0.7): "RoomieHub se actualizó a la X", once per phone after an update. */
export function WhatsNewCard() {
  const { t, i18n } = useTranslation();
  const { mode } = useAuth();
  const { offer } = useOnboarding();
  const navigate = useNavigate();
  const [seen, setSeen] = useState(readSeen);
  const version = CURRENT_RELEASE.version;
  // the demo is a fresh trial every time; a brand-new person gets the quick guide instead
  const show = mode !== 'demo' && offer !== undefined && shouldShowWhatsNew(seen, version, offer);

  useEffect(() => {
    if (offer === 'tour' && seen === null) {
      saveSeen(version);
      setSeen(version);
    }
  }, [offer, seen, version]);

  if (!show) return null;
  const dismiss = () => {
    saveSeen(version);
    setSeen(version);
  };
  const highlights = releaseEntries(CURRENT_RELEASE, i18n.language.startsWith('en') ? 'en' : 'es').slice(0, 3);

  return (
    <Card className="flex items-start gap-3 p-4" data-section="home" role="status">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-(--accent-soft) text-(--accent-ink)" aria-hidden>
        <Sparkles className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-md font-semibold">{t('whatsNewNotice.title', { version })}</p>
        <ul className="mt-2 space-y-1.5 text-sm text-muted">
          {highlights.map((c) => (
            <li key={c.text} className="flex items-start gap-2">
              <span className={cn('mt-0.5 inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-tight', RELEASE_KIND_PILL[c.kind])}>
                {t(`about.kind.${c.kind}`)}
              </span>
              <span className="line-clamp-2 min-w-0 flex-1">{c.text}</span>
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          className="mt-3"
          onClick={() => {
            dismiss();
            void navigate('/about#novedades');
          }}
        >
          {t('whatsNewNotice.open')}
        </Button>
      </div>
      <Button variant="ghost" size="icon" className="-mr-1 -mt-1 h-9 w-9" onClick={dismiss} aria-label={t('whatsNewNotice.dismiss')}>
        <X className="h-4 w-4" />
      </Button>
    </Card>
  );
}
