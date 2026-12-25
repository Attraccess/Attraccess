// Choose or upload a sliced file, check what it needs, confirm the empty bed and start it. Without the right to start
// (no running session) it only keeps the files.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Checkbox, ModalBody, ModalCloseTrigger, ModalFooter, ModalHeader, ModalHeading, Spinner } from '@heroui/react';
import {
  Button,
  SelectableCardList,
  StandardModal,
  StatusAlert,
  TableRowActions,
} from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import {
  deleteFile,
  fetchActiveSession,
  fetchFiles,
  fetchResource,
  fetchSetup,
  fetchPrinterList,
  previewUrl,
  startPrint,
  type MachineView,
  type PrinterFile,
} from '../api';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { errorText } from '../shared/errorText';
import { formatClock, formatDuration, formatGrams } from '../shared/format';
import { UploadButton } from '../shared/UploadButton';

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
  const [fileId, setFileId] = useState<number | null>(null);
  const [plate, setPlate] = useState<number | null>(null);
  const [mapping, setMapping] = useState<Record<number, number>>({});
  const [bedConfirmed, setBedConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useQuery({ queryKey: ['printers', 'files', id], queryFn: () => fetchFiles(id) });
  const endsAt = useAutomaticEnd(resourceId, view.rights.hasSession);
  const accept = useFileExtensions(id);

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
  const late = endsAt && chosen?.durationSeconds && Date.now() + chosen.durationSeconds * 1000 > endsAt.getTime();

  const select = (next: number | null) => {
    setFileId(next);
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
              accept={accept}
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
            renderItem={(item) => (
              <>
                <span className="pr:break-all pr:font-medium">{item.name}</span>
                <span className="pr:text-sm pr:text-muted">
                  {new Date(item.createdAt).toLocaleDateString(language)}
                </span>
              </>
            )}
            onSelectionChange={(next) => select(next === null ? null : Number(next))}
          />
        )}
        {file && chosen && (
          <div className="pr:flex pr:flex-col pr:gap-3">
            <div className="pr:flex pr:flex-wrap pr:items-start pr:gap-3">
              {chosen.hasPreview && (
                <img
                  src={previewUrl(id, file.id, chosen.plate)}
                  crossOrigin="use-credentials"
                  alt={t('dialog.preview')}
                  className="pr:size-28 pr:rounded-lg pr:bg-surface-secondary pr:object-contain"
                />
              )}
              <div className="pr:flex pr:min-w-0 pr:flex-1 pr:flex-col pr:gap-1">
                <p className="pr:font-medium" data-cy="printers-estimate">
                  {[
                    chosen.durationSeconds && t('dialog.about', { time: formatDuration(chosen.durationSeconds) }),
                    chosen.grams !== null && formatGrams(chosen.grams, language),
                    [...new Set(chosen.filaments.map((item) => item.type).filter(Boolean))].join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ') || t('dialog.noEstimate')}
                </p>
                <TableRowActions
                  itemName={file.name}
                  actions={[
                    {
                      key: 'delete',
                      label: t('files.delete'),
                      icon: Trash2Icon,
                      tone: 'danger',
                      confirm: { title: t('files.deleteTitle'), message: t('files.deleteText', { name: file.name }) },
                      onPress: () => remove(file),
                    },
                  ]}
                />
              </div>
            </div>
            {file.plates.length > 1 && (
              <ChoiceSelect
                label={t('dialog.plate')}
                value={String(chosen.plate)}
                options={file.plates.map((item) => ({
                  value: String(item.plate),
                  label: t('dialog.plateNumber', { plate: item.plate }),
                }))}
                onChange={(value) => {
                  setPlate(Number(value));
                  setMapping({});
                }}
              />
            )}
            {view.rights.start &&
              used.map((filament) => (
                <ChoiceSelect
                  key={filament.index}
                  label={t('dialog.filament', {
                    number: filament.index + 1,
                    type: filament.type ?? t('card.unknownMaterial'),
                  })}
                  value={String(slotOf(filament.index) ?? '')}
                  options={slots.map((slot) => ({
                    value: String(slot.slot),
                    label: [slot.name, slot.type, slot.color].filter(Boolean).join(' · '),
                  }))}
                  onChange={(value) => setMapping((current) => ({ ...current, [filament.index]: Number(value) }))}
                  dataCy={`printers-mapping-${filament.index}`}
                />
              ))}
            {view.rights.start && late && endsAt && chosen.durationSeconds && (
              <StatusAlert status="warning" title={t('dialog.lateTitle')} data-cy="printers-late">
                {t('dialog.lateText', {
                  end: formatClock(endsAt, language),
                  done: formatClock(new Date(Date.now() + chosen.durationSeconds * 1000), language),
                })}
              </StatusAlert>
            )}
            {view.rights.start && (
              <Checkbox isSelected={bedConfirmed} onChange={setBedConfirmed} data-cy="printers-bed">
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  {t('dialog.bed')}
                </Checkbox.Content>
              </Checkbox>
            )}
          </div>
        )}
        {!view.rights.start && <p className="pr:text-sm pr:text-muted">{t('dialog.startNeedsSession')}</p>}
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

/** File name endings the printer's brand takes; only administrators can ask, others get no filter. */
function useFileExtensions(printerId: number): string[] | undefined {
  const printers = useQuery({ queryKey: ['printers', 'list'], queryFn: fetchPrinterList, retry: false });
  const setup = useQuery({ queryKey: ['printers', 'setup'], queryFn: fetchSetup, retry: false });
  const driver = printers.data?.find((printer) => printer.id === printerId)?.driver;
  return setup.data?.find((item) => item.id === driver)?.fileExtensions;
}
