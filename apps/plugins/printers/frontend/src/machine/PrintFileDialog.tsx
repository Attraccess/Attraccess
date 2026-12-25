// Choose or upload a sliced file, check what it needs, confirm the empty bed and start it. Without the right to start
// (no running session) it only keeps the files.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ModalBody, ModalCloseTrigger, ModalFooter, ModalHeader, ModalHeading, Spinner } from '@heroui/react';
import { Button, SelectableCardList, StandardModal, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  deleteFile,
  fetchActiveSession,
  fetchFiles,
  fetchResource,
  startPrint,
  type MachineView,
  type PrinterFile,
} from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { UploadButton } from '../shared/UploadButton';
import { PrintSettings } from './PrintSettings';
import { usePrintDialog } from './usePrintDialog';

export function PrintFileDialog({
  resourceId,
  view,
  onClose,
  onStarted,
}: {
  resourceId: number;
  view: MachineView;
  onClose: () => void;
  onStarted: () => unknown;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const id = view.printerId;
  const { fileId, selectFile } = usePrintDialog(resourceId);
  const [plate, setPlate] = useState<number | null>(null);
  const [mapping, setMapping] = useState<Record<number, number>>({});
  const [bedConfirmed, setBedConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useQuery({ queryKey: ['printers', 'files', id], queryFn: () => fetchFiles(id) });
  const endsAt = useAutomaticEnd(resourceId, view.rights.hasSession);

  const file = files.data?.find((item) => item.id === fileId) ?? null;
  const chosen = file?.plates.find((item) => item.plate === plate) ?? file?.plates[0] ?? null;
  const slots = view.materials.filter((slot) => slot.loaded);
  const needsMapping = view.capabilities.includes('materials') && slots.length > 0 && !!chosen;
  const used = needsMapping ? chosen.filaments : [];
  const slotOf = (index: number): number | undefined => {
    const suggested = chosen?.suggestedMapping?.[index];
    return mapping[index] ?? (suggested !== undefined && suggested >= 0 ? suggested : undefined);
  };
  const unmapped = used.some((filament) => slotOf(filament.index) === undefined);

  const select = (next: number | null) => {
    selectFile(next);
    setPlate(null);
    setMapping({});
    setBedConfirmed(false);
    setError(null);
  };

  const reload = () => client.invalidateQueries({ queryKey: ['printers', 'files', id] });

  const remove = async (item: PrinterFile) => {
    await deleteFile(id, item.id);
    select(null);
    await reload();
  };

  const start = async () => {
    if (!file || !chosen) return;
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
      await onStarted();
      onClose();
    } catch (failure) {
      setError(errorText(failure, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StandardModal isOpen onOpenChange={(open) => !open && !busy && onClose()} size="lg" data-cy="printers-dialog">
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader>
        <ModalHeading>{t(view.rights.start ? 'card.printFile' : 'card.myFiles')}</ModalHeading>
      </ModalHeader>
      <ModalBody className="pr:flex pr:flex-col pr:gap-4">
        <div className="pr:flex pr:flex-wrap pr:items-center pr:justify-between pr:gap-2">
          <span className="pr:text-sm pr:text-muted">{t('dialog.choose')}</span>
          {view.rights.upload && (
            <UploadButton
              printerId={id}
              accept={view.fileExtensions}
              onUploaded={async (uploaded) => {
                await reload();
                select(uploaded.id);
              }}
            />
          )}
        </div>
        {files.isError && <StatusAlert status="danger" title={errorText(files.error, language)} />}
        {files.isLoading && <Spinner />}
        {files.data?.length === 0 && <p className="pr:text-sm pr:text-muted">{t('files.empty')}</p>}
        {!!files.data?.length && (
          <SelectableCardList
            aria-label={t('dialog.choose')}
            selectionMode="single"
            selectedId={fileId === null ? null : String(fileId)}
            items={files.data}
            getItemId={(item) => String(item.id)}
            getItemTextValue={(item) => item.name}
            maxHeight="14rem"
            // On a short screen the dialog scrolls; the list must not shrink to one row.
            className="pr:shrink-0"
            renderItem={(item) => (
              <>
                <span className="pr:break-all pr:font-medium">{item.name}</span>
                <span className="pr:text-sm pr:text-muted">
                  {[new Date(item.createdAt).toLocaleDateString(language), item.uploader?.username]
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
            used={used}
            slotOf={slotOf}
            endsAt={endsAt}
            bedConfirmed={bedConfirmed}
            onPlate={(next) => {
              setPlate(next);
              setMapping({});
            }}
            onMap={(index, slot) => setMapping((current) => ({ ...current, [index]: slot }))}
            onBed={setBedConfirmed}
            onDelete={() => remove(file)}
          />
        )}
        {!view.rights.start && !view.rights.hasSession && view.rights.mayStartSession && (
          <p className="pr:text-sm pr:text-muted">{t('dialog.startNeedsSession')}</p>
        )}
        {error && <StatusAlert status="danger" title={error} data-cy="printers-start-error" />}
      </ModalBody>
      <ModalFooter className="pr:flex-wrap">
        <Button variant="secondary" onPress={onClose} isDisabled={busy}>
          {t('common.close')}
        </Button>
        {view.rights.start && (
          <Button
            variant="primary"
            onPress={() => void start()}
            isPending={busy}
            isDisabled={!file || !bedConfirmed || unmapped}
            data-cy="printers-start"
          >
            {t('dialog.start')}
          </Button>
        )}
      </ModalFooter>
    </StandardModal>
  );
}

/** When the running session ends by itself, or null when it does not. */
function useAutomaticEnd(resourceId: number, hasSession: boolean): Date | null {
  const resource = useQuery({
    queryKey: ['printers', 'resource', resourceId],
    queryFn: () => fetchResource(resourceId),
    enabled: hasSession,
  });
  const session = useQuery({
    queryKey: ['printers', 'session', resourceId],
    queryFn: () => fetchActiveSession(resourceId),
    enabled: hasSession,
  });
  const minutes = resource.data?.maxSessionDurationMinutes;
  const started = session.data?.usage?.startTime;
  return minutes && started ? new Date(new Date(started).getTime() + minutes * 60_000) : null;
}
