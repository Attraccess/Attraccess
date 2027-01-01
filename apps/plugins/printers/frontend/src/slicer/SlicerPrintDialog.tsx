// Printing what was just sliced without leaving the slicer: first a session on the resource, when the person has none,
// then a last check and the start.
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ModalBody, ModalCloseTrigger, ModalFooter, ModalHeader, ModalHeading, Spinner } from '@heroui/react';
import { PluginSessionStart } from '@attraccess/plugins-frontend-sdk';
import { Button, StandardModal, StatusAlert, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { CheckIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchFiles, PrintersApiError, type MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { PrintChecks } from '../machine/PrintChecks';
import { SlicedFor } from '../machine/SlicedFor';
import { usePrintStart } from '../machine/usePrintStart';
import { errorText } from '../shared/errorText';
import { FailureAlert } from '../shared/FailureAlert';
import { formatDuration, formatGrams } from '../shared/format';
import { useClock } from '../shared/useClock';

/** The two steps; the first one is done once the person has a session. */
function Steps({ isChecking }: { isChecking: boolean }) {
  const { t } = usePrinterTranslations();
  const steps = [t('slicer.print.stepSession'), t('slicer.print.stepCheck')];
  const at = isChecking ? 1 : 0;
  const box = useRef<HTMLOListElement>(null);
  const before = useRef(at);
  // What had the focus went away with the step before; and the new one is read out.
  useEffect(() => {
    if (at > before.current) box.current?.querySelector<HTMLElement>('[aria-current]')?.focus();
    before.current = at;
  }, [at]);
  return (
    <ol ref={box} className="pr:flex pr:items-center pr:gap-3 pr:text-sm">
      {steps.map((name, index) => (
        <li
          key={name}
          aria-current={index === at ? 'step' : undefined}
          tabIndex={-1}
          className={`pr:flex pr:outline-none pr:items-center pr:gap-2 ${index > 0 ? 'pr:before:mr-1 pr:before:h-px pr:before:w-6 pr:before:bg-border' : ''} ${index === at ? 'pr:font-medium' : 'pr:text-muted'}`}
        >
          <span
            aria-hidden
            className={`pr:flex pr:size-6 pr:shrink-0 pr:items-center pr:justify-center pr:rounded-full pr:text-xs ${index <= at ? 'pr:bg-accent pr:text-accent-foreground' : 'pr:bg-default'}`}
          >
            {index < at ? <CheckIcon className="pr:size-3.5" /> : index + 1}
          </span>
          {name}
        </li>
      ))}
    </ol>
  );
}

export function SlicerPrintDialog({
  resourceId,
  view,
  fileId,
  isShown,
  fileName,
  onViewChanged,
  onStarted,
  onOutdated,
  onClose,
}: {
  resourceId: number;
  view: MachineView;
  /** The kept result. */
  fileId: number;
  /** It still is the result of what the page shows. */
  isShown: boolean;
  fileName: string;
  /** Reads the printer and the person's rights on it anew. */
  onViewChanged: () => Promise<unknown>;
  onStarted: () => void;
  /** The result is not the one of the file any more, or gone; the reason, unless the page says it itself. */
  onOutdated: (reason: string | null) => void;
  onClose: () => void;
}) {
  const { t } = usePrinterTranslations();
  const language = useTranslationState((state) => state.language);
  const clock = useClock();
  const client = useQueryClient();
  const navigate = useNavigate();
  const printerId = view.printerId;
  /** The session was missing at some time while the dialog is open: when it was opened, or it ended since. */
  const [isSessionNeeded, setSessionNeeded] = useState(!view.rights.hasSession);
  if (!view.rights.hasSession && !isSessionNeeded) setSessionNeeded(true);
  const isChecking = view.rights.hasSession;
  const filesKey = ['printers', 'files', printerId];
  const files = useQuery({ queryKey: filesKey, queryFn: () => fetchFiles(printerId) });
  const file = files.data?.find((item) => item.id === fileId && !item.outdated) ?? null;
  const print = usePrintStart(resourceId, view, file);
  const { chosen, isSending } = print;
  const done = chosen?.durationSeconds ? new Date(Date.now() + chosen.durationSeconds * 1000) : null;

  const send = () =>
    print.send(async () => {
      await onViewChanged().catch(() => undefined);
      onStarted();
    });

  // What the server no longer has cannot be started from here, however it is answered.
  const code = print.error instanceof PrintersApiError ? print.error.code : undefined;
  const isStale = code === 'file_outdated' || code === 'file_missing';
  /** The list was read and does not have it. */
  const isMissing = files.isSuccess && !files.isFetching && !file;
  // While it is sent its answer is waited for.
  const isGone = isMissing || (!isShown && !isSending);
  const close = () => {
    if (isSending) return;
    void client.invalidateQueries({ queryKey: filesKey });
    if (isStale || isGone) onOutdated(code === 'file_outdated' ? errorText(print.error, language) : null);
    onClose();
  };

  const elsewhere = (
    <div className="pr:flex pr:flex-col pr:items-start pr:gap-3">
      <p className="pr:text-sm">{t('slicer.print.sessionElsewhere')}</p>
      <Button
        variant="primary"
        onPress={() => navigate(`/resources/${resourceId}?print=${resourceId}&printFile=${fileId}`)}
      >
        {t('slicer.print.toResource')}
      </Button>
    </div>
  );

  const checks = () => {
    if (isGone) return <StatusAlert status="warning" title={t('slicer.check.gone')} />;
    if (files.isLoading) return <Spinner />;
    if (files.isError && !files.data) return <FailureAlert failure={files.error} />;
    if (!file || !chosen) return <Spinner />;
    const amounts = [
      chosen.durationSeconds && formatDuration(chosen.durationSeconds),
      chosen.grams !== null && formatGrams(chosen.grams, language),
    ].filter(Boolean);
    return (
      <>
        <div className="pr:flex pr:flex-col pr:gap-1 pr:rounded-xl pr:border pr:border-border pr:bg-surface-secondary pr:p-3">
          <p className="pr:font-medium" data-cy="printers-estimate">
            {amounts.join(' · ') || t('dialog.noEstimate')}
          </p>
          {done && <p className="pr:text-sm pr:text-muted">{t('slicer.print.doneAbout', { time: clock(done) })}</p>}
          <SlicedFor plate={chosen} />
        </div>
        {!view.rights.start && <StatusAlert status="warning" title={t('slicer.check.cannotStart.notAllowed')} />}
        <PrintChecks view={view} start={print} isDisabled={isSending} />
        {isSessionNeeded && <p className="pr:text-xs pr:text-muted">{t('slicer.print.sessionRuns')}</p>}
      </>
    );
  };

  return (
    <StandardModal isOpen onOpenChange={(open) => !open && close()} size="md" data-cy="printers-slicer-print">
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader>
        <ModalHeading>{t('slicer.print.title', { name: fileName })}</ModalHeading>
      </ModalHeader>
      <ModalBody className="pr:flex pr:flex-col pr:gap-4">
        {isSessionNeeded && !isGone && <Steps isChecking={isChecking} />}
        {/* Also before the session: it would be started for nothing. */}
        {isChecking || isGone ? (
          checks()
        ) : (
          <>
            <p className="pr:text-sm">{t('slicer.print.needsSession', { name: view.name })}</p>
            <PluginSessionStart resourceId={resourceId} onSession={() => void onViewChanged()} fallback={elsewhere} />
          </>
        )}
      </ModalBody>
      {/* Not in the scrolled part: how the start went is seen wherever the person is in it. */}
      {isSending && (
        <p className="pr:my-3 pr:text-sm pr:text-muted" role="status">
          {t('dialog.sending')}
        </p>
      )}
      {print.error !== null && (
        <div className="pr:my-3 pr:shrink-0">
          {code === 'file_missing' ? (
            <StatusAlert role="alert" status="warning" title={t('slicer.check.gone')} />
          ) : (
            <FailureAlert failure={print.error} data-cy="printers-start-error" />
          )}
        </div>
      )}
      <ModalFooter>
        <Button variant="secondary" onPress={close} isDisabled={isSending}>
          {t('common.cancel')}
        </Button>
        {isChecking && !isGone && (
          <Button
            variant="primary"
            onPress={() => void send()}
            isPending={isSending}
            isDisabled={!print.isReady || !view.rights.start || isStale}
            data-cy="printers-start"
          >
            {t('dialog.start')}
          </Button>
        )}
      </ModalFooter>
    </StandardModal>
  );
}
