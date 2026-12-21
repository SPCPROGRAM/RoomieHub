import { useState } from 'react';
import { Bug, Copy, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { formatDateTime } from '@/domain/dates';
import { clearErrors, errorsAsText, readErrors } from '@/lib/errorLog';
import { usePreferences } from '@/providers/PreferencesProvider';
import { useToast } from '@/providers/ToastProvider';

/** Errors this device recorded (nothing leaves the phone unless the person copies it). */
export function ErrorLogCard() {
  const { t } = useTranslation();
  const { intl } = usePreferences();
  const toast = useToast();
  const [list, setList] = useState(readErrors);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(errorsAsText(list));
      toast.success(t('errorLog.copied'));
    } catch {
      toast.info(t('errorLog.copyFailed'));
    }
  };

  return (
    <Card>
      <CardHeader title={t('errorLog.title')} subtitle={t('errorLog.hint')} icon={<Bug className="h-4.5 w-4.5" />} />
      <CardBody className="space-y-3">
        {list.length === 0 ? (
          <p className="text-sm text-muted">{t('errorLog.empty')}</p>
        ) : (
          <>
            <ul className="max-h-64 space-y-2 overflow-y-auto">
              {list.map((e) => (
                <li key={`${e.at}-${e.message}`} className="rounded-xl bg-sunken px-3 py-2 text-xs">
                  <p className="text-subtle">
                    <time dateTime={e.at}>{formatDateTime(e.at, intl)}</time> · {e.where || '/'} · v{e.version}
                  </p>
                  <p className="mt-0.5 break-words font-mono text-ink">{e.message}</p>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="soft" icon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>
                {t('errorLog.copy')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => {
                  clearErrors();
                  setList([]);
                  toast.success(t('errorLog.cleared'));
                }}
              >
                {t('errorLog.clear')}
              </Button>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}
