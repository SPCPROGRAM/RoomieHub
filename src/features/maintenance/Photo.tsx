import { useEffect, useState } from 'react';
import { ImageOff, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Spinner } from '@/components/ui/Feedback';
import { useAuth } from '@/providers/AuthProvider';

/** A stored photo (signed URL loaded on demand), optionally removable. */
export function Photo({ path, onRemove, canRemove }: { path: string; onRemove: () => void; canRemove: boolean }) {
  const { t } = useTranslation();
  const { repo } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    repo
      .photoUrl(path)
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [repo, path]);
  return (
    <div className="group relative aspect-square overflow-hidden rounded-xl bg-sunken">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
        </a>
      ) : failed ? (
        <div className="grid h-full place-items-center text-subtle" title={t('errors.photo_unavailable')}>
          <ImageOff className="h-5 w-5" />
        </div>
      ) : (
        <div className="grid h-full place-items-center">
          <Spinner />
        </div>
      )}
      {canRemove && (
        <button type="button" onClick={onRemove} className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white" aria-label={t('maintenance.removePhoto')}>
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
