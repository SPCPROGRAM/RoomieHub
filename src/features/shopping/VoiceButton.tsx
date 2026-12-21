import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

/** The few parts of the Web Speech API used here (not in TypeScript's DOM types). */
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Dictate the list ("leche por dos, arroz y pan"). Only shown where the browser can do it; the
 * keyboard's own microphone works everywhere else.
 */
export function VoiceButton({ onText, disabled }: { onText: (text: string) => void; disabled?: boolean }) {
  const { t, i18n } = useTranslation();
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const Ctor = recognitionCtor();
  useEffect(() => () => rec.current?.stop(), []);
  if (!Ctor) return null;

  const toggle = () => {
    if (listening) return rec.current?.stop();
    const r = new Ctor();
    r.lang = i18n.language.startsWith('en') ? 'en-US' : 'es-CO';
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const text = Array.from(e.results, (res) => res[0]?.transcript ?? '').join(', ');
      // "por dos" / "times two" said out loud → "x2"
      onText(text.replace(/\s+(?:por|times)\s+(\d+)/gi, ' x$1'));
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  return (
    <Button
      type="button"
      variant={listening ? 'primary' : 'secondary'}
      size="icon"
      className={cn('h-11 w-11 shrink-0', listening && 'animate-pulse')}
      onClick={toggle}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? t('shopping.voice.stop') : t('shopping.voice.start')}
    >
      {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
    </Button>
  );
}
