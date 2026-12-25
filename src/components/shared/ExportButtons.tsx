import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { toCsv } from '@/domain/money';

/** Saves a CSV file on the device. Spanish Excel separates columns with ";" (the comma is its decimal mark). */
export function downloadCsv(rows: readonly (readonly (string | number)[])[], fileName: string, language: string) {
  const blob = new Blob([toCsv(rows, language.startsWith('es') ? ';' : ',')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * "CSV" and "PDF" buttons. PDF opens the print dialog on a print-only page (#rh-print, see index.css)
 * that the phone saves with "Guardar como PDF".
 */
export function ExportButtons({ rows, fileName, disabled, print }: { rows: () => (string | number)[][]; fileName: string; disabled?: boolean; print: () => ReactNode }) {
  const { i18n } = useTranslation();
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    const id = window.setTimeout(() => window.print(), 50);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  return (
    <>
      <Button size="sm" variant="ghost" icon={<FileDown className="h-4 w-4" />} disabled={disabled} onClick={() => downloadCsv(rows(), fileName, i18n.language)}>
        CSV
      </Button>
      <Button size="sm" variant="ghost" icon={<Printer className="h-4 w-4" />} disabled={disabled} onClick={() => setPrinting(true)}>
        PDF
      </Button>
      {printing &&
        createPortal(
          <div id="rh-print" className="p-8 text-black">
            {print()}
          </div>,
          document.body,
        )}
    </>
  );
}
