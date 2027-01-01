// That the slice is ready to print, or what became of the print started from it.
import { useEffect, useRef } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { usePrinterTranslations } from '../i18n';
import { Note } from './Note';

export function PrintNotes({
  printerName,
  resourceId,
  isKept,
  started,
  start,
  isOwn,
}: {
  printerName: string;
  resourceId: number | null;
  /** The result is there to be printed. */
  isKept: boolean;
  /** It was started from here: the file is on its way, or it prints. */
  started: 'sending' | 'printing' | null;
  /** The same as long as it is the same start; null before one. */
  start: object | null;
  /** False for a manager who looks at another person's file. */
  isOwn: boolean;
}) {
  const { t } = usePrinterTranslations();
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  // The button that opened the print dialog is off by now, so the focus would be lost with the dialog.
  // Once per start: the note also comes back when a change is undone, and must not take the focus from a field then.
  useEffect(() => {
    if (start) box.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [start]);

  if (started !== null)
    return (
      <div ref={box}>
        <Note status="info" role="status">
          {t(started === 'sending' ? 'card.starting' : 'slicer.print.started')}
          {resourceId !== null && (
            <Button size="sm" variant="secondary" onPress={() => navigate(`/resources/${resourceId}`)}>
              {t('slicer.print.toResource')}
            </Button>
          )}
        </Note>
      </div>
    );
  if (!isKept) return null;
  return (
    <Note status="success">{t(isOwn ? 'slicer.check.kept' : 'slicer.check.keptForOwner', { name: printerName })}</Note>
  );
}
