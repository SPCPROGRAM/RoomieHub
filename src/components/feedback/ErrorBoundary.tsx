import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Feedback';
import { isStaleChunkError, logError } from '@/lib/errorLog';

function Fallback({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const stale = isStaleChunkError(error);
  return (
    <div role="alert" className="grid min-h-[50dvh] place-items-center p-4">
      <EmptyState
        icon={<AlertTriangle className="h-6 w-6" />}
        title={stale ? t('errorBoundary.staleTitle') : t('errorBoundary.title')}
        hint={stale ? t('errorBoundary.staleHint') : t('errorBoundary.hint')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {stale ? (
              <Button icon={<RefreshCw className="h-4 w-4" />} onClick={() => window.location.reload()}>
                {t('errorBoundary.reload')}
              </Button>
            ) : (
              <Button icon={<RotateCcw className="h-4 w-4" />} onClick={onRetry}>
                {t('common.retry')}
              </Button>
            )}
            <Button variant="secondary" icon={<Home className="h-4 w-4" />} onClick={() => window.location.assign('/')}>
              {t('errorBoundary.home')}
            </Button>
          </div>
        }
      />
    </div>
  );
}

/**
 * One broken screen must not take the whole app down: it shows a way out (retry, home) and the
 * error goes to the local log (Ajustes → Información). Key it by route so moving away resets it.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; /** Shown instead of the default screen (e.g. null for an optional overlay). */ fallback?: ReactNode; onError?: () => void }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    void info;
    logError(error);
    this.props.onError?.();
  }

  override render() {
    if (this.state.error) return this.props.fallback !== undefined ? this.props.fallback : <Fallback error={this.state.error} onRetry={() => this.setState({ error: null })} />;
    return this.props.children;
  }
}
