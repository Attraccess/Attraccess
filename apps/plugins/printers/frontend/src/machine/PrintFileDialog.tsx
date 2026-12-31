// Choose or upload a sliced file, check what it needs, confirm the empty bed and start it. While nothing can be started
// (no running session, a printer that is busy or off) it only keeps the files.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ModalBody, ModalCloseTrigger, ModalFooter, ModalHeader, ModalHeading, Spinner } from '@heroui/react';
import {
  Button,
  SelectableCardList,
  StandardModal,
  StatusAlert,
  useDateTimeFormatter,
} from '@attraccess/plugins-frontend-ui';
import { deleteFile, fetchFiles, startPrint, type MachineView, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { FailureAlert } from '../shared/FailureAlert';
import { libraryKey } from '../slicer/projectCache';
import { formatDuration, formatGrams } from '../shared/format';
import { RefreshNotice } from '../shared/RefreshNotice';
import { UploadButton } from '../shared/UploadButton';
import { filamentsToMap, offeredSlots, suggestedSlot } from './materialChoice';
import { NotReadyFiles } from './NotReadyFiles';
import { PrintSettings } from './PrintSettings';
import { useAutomaticEnd } from './useAutomaticEnd';
import { usePrintDialog } from './usePrintDialog';

export function PrintFileDialog({
  resourceId,
  view,
  canPrint,
  onClose,
  onStarted,
}: {
  resourceId: number;
  view: MachineView;
  /** The person may start a print and the printer is ready for one. */
  canPrint: boolean;
  onClose: () => void;
  onStarted: () => unknown;
}) {
  const { t, language } = usePrinterTranslations();
  const formatDate = useDateTimeFormatter({ showTime: false });
  /** How long all plates take and what they weigh, when the file says so. */
  const amountsOf = ({ plates }: PrinterFile) => {
    const seconds = plates.reduce((sum, item) => sum + (item.durationSeconds ?? 0), 0);
    const grams = plates.reduce((sum, item) => sum + (item.grams ?? 0), 0);
    const known = [seconds ? formatDuration(seconds) : null, grams ? formatGrams(grams, language) : null];
    return known.some(Boolean) ? known : null;
  };
  const client = useQueryClient();
  const id = view.printerId;
  const { fileId, selectFile } = usePrintDialog(resourceId);
  const [plate, setPlate] = useState<number | null>(null);
  const [mapping, setMapping] = useState<Record<number, number>>({});
  const [bedConfirmed, setBedConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const files = useQuery({ queryKey: ['printers', 'files', id], queryFn: () => fetchFiles(id) });
  const endsAt = useAutomaticEnd(resourceId, view.rights.hasSession);
  // The start being sent makes the printer busy: the dialog must not change under it.
  const start = canPrint || busy;

  // A file sliced for this printer before it, or the file behind it, changed cannot be started.
  const ready = files.data?.filter((item) => !item.outdated);
  const file = ready?.find((item) => item.id === fileId) ?? null;
  const chosen = file?.plates.find((item) => item.plate === plate) ?? file?.plates[0] ?? null;
  const slots = offeredSlots(view);
  const used = filamentsToMap(chosen, slots);
  const slotOf = (index: number) => mapping[index] ?? suggestedSlot(chosen, used, slots, index);
  const unmapped = used.some((filament) => slotOf(filament.index) === undefined);

  const select = (next: number | null) => {
    selectFile(next);
    setPlate(null);
    setMapping({});
    setBedConfirmed(false);
    setError(null);
  };

  /** Both halves: what is deleted among the ready files may be a model to slice again. Nobody waits for that one. */
  const reload = () => {
    void client.invalidateQueries({ queryKey: libraryKey });
    return client.invalidateQueries({ queryKey: ['printers', 'files', id] });
  };

  const remove = async (item: PrinterFile) => {
    setError(null);
    try {
      await deleteFile(id, item.id);
      select(null);
    } catch (failure) {
      setError(new Error(`${t('files.deleteFailed')}: ${errorText(failure, language)}`));
    }
    await reload();
  };

  const send = async () => {
    if (!file || !chosen || busy) return;
    setBusy(true);
    setError(null);
    try {
      const length = used.length ? Math.max(...used.map((filament) => filament.index)) + 1 : 0;
      await startPrint(id, {
        fileId: file.id,
        plate: chosen.plate,
        bedConfirmed,
        ...(length ? { materialMapping: Array.from({ length }, (_, index) => slotOf(index) ?? -1) } : {}),
      });
      // Started or still being sent: the card says which.
      await onStarted();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  // Closing would hide how an upload or a start ended.
  const locked = busy || uploading;
  return (
    <StandardModal isOpen onOpenChange={(open) => !open && !locked && onClose()} size="lg" data-cy="printers-dialog">
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader>
        <ModalHeading>{t(start ? 'card.printFile' : 'card.myFiles')}</ModalHeading>
      </ModalHeader>
      <ModalBody className="pr:flex pr:flex-col pr:gap-4">
        <div className="pr:flex pr:flex-wrap pr:items-center pr:justify-between pr:gap-2">
          <span className="pr:text-sm pr:text-muted">{t('dialog.choose')}</span>
          {view.rights.upload && (
            <div className="pr:flex pr:flex-wrap pr:gap-2">
              <UploadButton
                printerId={id}
                accept={view.fileExtensions}
                from={resourceId}
                onBusy={setUploading}
                onUploaded={async (uploaded) => {
                  await reload();
                  select(uploaded.id);
                }}
              />
            </div>
          )}
        </div>
        {files.isError && !files.data && (
          <StatusAlert role="alert" status="danger" title={errorText(files.error, language)} />
        )}
        {files.data && <RefreshNotice error={files.error} />}
        {files.isLoading && <Spinner />}
        {ready && <h4 className="pr:text-sm pr:font-medium">{t('dialog.readyFor', { name: view.name })}</h4>}
        {ready?.length === 0 && <p className="pr:text-sm pr:text-muted">{t('files.empty')}</p>}
        {!!ready?.length && (
          <SelectableCardList
            aria-label={t('dialog.choose')}
            selectionMode="single"
            selectedId={fileId === null ? null : String(fileId)}
            items={ready}
            getItemId={(item) => String(item.id)}
            getItemTextValue={(item) => item.name}
            maxHeight="14rem"
            // On a short screen the dialog scrolls; the list must not shrink to one row. The list's own padding, which
            // holds the focus ring, would set these cards in from those of the files that are not ready.
            className="pr:-mx-1 pr:w-auto pr:shrink-0"
            renderItem={(item) => (
              <>
                <span className="pr:wrap-anywhere pr:font-medium">{item.name}</span>
                <span className="pr:text-sm pr:text-muted">
                  {[...(amountsOf(item) ?? [formatDate(item.createdAt)]), item.uploader?.username]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </>
            )}
            onSelectionChange={(next) => select(next === null ? null : Number(next))}
          />
        )}
        {file && chosen && (
          <PrintSettings
            view={view}
            file={file}
            chosen={chosen}
            start={start}
            used={used}
            slots={slots}
            slotOf={slotOf}
            endsAt={endsAt}
            bedConfirmed={bedConfirmed}
            isDisabled={busy}
            onPlate={(next) => {
              setPlate(next);
              setMapping({});
            }}
            onMap={(index, slot) => setMapping((current) => ({ ...current, [index]: slot }))}
            onBed={setBedConfirmed}
            onDelete={() => remove(file)}
          />
        )}
        {view.rights.upload && (
          <NotReadyFiles printerId={id} printerName={view.name} resourceId={resourceId} onChanged={reload} />
        )}
        {!view.rights.hasSession && view.rights.mayStartSession && (
          <p className="pr:text-sm pr:text-muted">{t('dialog.startNeedsSession')}</p>
        )}
        {view.rights.start && !start && <p className="pr:text-sm pr:text-muted">{t('dialog.notReady')}</p>}
        {busy && (
          <p className="pr:text-sm pr:text-muted" role="status">
            {t('dialog.sending')}
          </p>
        )}
        {error !== null && <FailureAlert failure={error} data-cy="printers-start-error" />}
      </ModalBody>
      <ModalFooter className="pr:flex-wrap">
        <Button variant="secondary" onPress={onClose} isDisabled={locked}>
          {t('common.close')}
        </Button>
        {start && (
          <Button
            variant="primary"
            onPress={() => void send()}
            isPending={busy}
            isDisabled={!file || !bedConfirmed || unmapped || uploading}
            data-cy="printers-start"
          >
            {t('dialog.start')}
          </Button>
        )}
      </ModalFooter>
    </StandardModal>
  );
}
