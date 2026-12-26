// The files that cannot be printed on this printer as they are: models to slice for it, and sliced files of other
// printers. Used by the print dialog.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Card } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { LibraryEntry, SlicedFileView } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { libraryKey } from '../slicer/projectCache';
import { SlicedPrintersDialog } from '../slicer/SlicedPrintersDialog';
import { Standing } from '../slicer/StandingChips';
import { canSlice, fetchLibrary, fetchSliced, fetchSlicer, slicerPath } from '../slicer/slicerApi';

export function NotReadyFiles({
  printerId,
  printerName,
  resourceId,
  onChanged,
}: {
  printerId: number;
  printerName: string;
  resourceId: number;
  /** A file was made ready for this printer. */
  onChanged: () => unknown;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const navigate = useNavigate();
  const slicer = useQuery({
    queryKey: ['printers', 'slicer', printerId],
    queryFn: () => fetchSlicer(printerId),
    retry: false,
  });
  const entries = useQuery({ queryKey: [...libraryKey, false], queryFn: () => fetchLibrary(false) });
  const [asked, setAsked] = useState<SlicedFileView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ready = (entry: LibraryEntry) =>
    entry.printers.some((item) => item.printerId === printerId && item.state === 'ready');
  const shown = (entries.data ?? []).filter(
    (entry) => !ready(entry) && (entry.kind === 'sliced' || canSlice(slicer.data)),
  );
  if (shown.length === 0 && !error) return null;

  const reason = (entry: LibraryEntry) => {
    if (entry.kind === 'sliced')
      return (
        <Standing state="none">{t(entry.unassigned ? 'slicer.standing.unassigned' : 'dialog.otherPrinter')}</Standing>
      );
    const state = entry.printers.find((item) => item.printerId === printerId)?.state ?? 'none';
    return <Standing state={state}>{t(`slicer.standing.${state}`)}</Standing>;
  };

  const act = (entry: LibraryEntry) => {
    if (entry.kind === 'model') return navigate(slicerPath(entry.id, printerId, resourceId));
    setError(null);
    void fetchSliced(entry.id).then(setAsked, (failure) => setError(errorText(failure, language)));
  };

  const label = (entry: LibraryEntry) => {
    if (entry.kind === 'sliced') return t('slicer.files.change');
    const state = entry.printers.find((item) => item.printerId === printerId)?.state;
    return t(state === 'outdated' ? 'slicer.sliceAgain' : 'slicer.slice');
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-2" data-cy="printers-not-ready">
      <h4 className="pr:text-sm pr:font-medium">{t('dialog.notReadyFor', { name: printerName })}</h4>
      {error && <StatusAlert role="alert" status="danger" title={error} />}
      <ul className="pr:flex pr:flex-col pr:gap-2">
        {shown.map((entry) => (
          <li key={`${entry.kind}-${entry.id}`}>
            <Card variant="secondary">
              <Card.Content className="pr:flex pr:flex-row pr:flex-wrap pr:items-center pr:justify-between pr:gap-2">
                <span className="pr:flex pr:min-w-0 pr:flex-col">
                  <span className="pr:wrap-anywhere pr:font-medium">{entry.name}</span>
                  <span className="pr:text-sm pr:text-muted">{reason(entry)}</span>
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`${label(entry)}: ${entry.name}`}
                  onPress={() => act(entry)}
                >
                  {label(entry)}
                </Button>
              </Card.Content>
            </Card>
          </li>
        ))}
      </ul>
      {asked && (
        <SlicedPrintersDialog
          file={asked}
          onSaved={async () => {
            setAsked(null);
            await client.invalidateQueries({ queryKey: libraryKey });
            await onChanged();
          }}
          onClose={() => setAsked(null)}
        />
      )}
    </div>
  );
}
