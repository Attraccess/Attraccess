// For which printers an already sliced file was made: it is offered and started there only. Used by the file list.
import { useState } from 'react';
import { ModalBody, ModalCloseTrigger, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, SelectableCardList, StandardModal, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { SlicedFileView } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { saveSlicedPrinters } from './slicerApi';

export function SlicedPrintersDialog({
  file,
  isNew = false,
  onSaved,
  onClose,
}: {
  file: SlicedFileView;
  /** Just uploaded: cancelling takes the file away again. */
  isNew?: boolean;
  onSaved: () => unknown;
  onClose: () => unknown;
}) {
  const { t, language } = usePrinterTranslations();
  const [selected, setSelected] = useState<Set<string>>(
    () =>
      new Set(
        (file.printerIds.length || file.isElsewhere
          ? file.printerIds
          : file.candidates.filter((item) => item.named && !item.refusal).map((item) => item.printerId)
        ).map(String),
      ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The file may also be linked to printers the person may not use: those are not counted, and stay linked.
  const chosen = file.candidates.map((item) => item.printerId).filter((id) => selected.has(String(id)));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveSlicedPrinters(file.id, chosen);
      await onSaved();
    } catch (failure) {
      setError(errorText(failure, language));
      setBusy(false);
    }
  };

  return (
    <StandardModal isOpen onOpenChange={(open) => !open && !busy && void onClose()} size="lg">
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader>
        {/* Clear of the close button in the corner. */}
        <ModalHeading className="pr:pr-8 pr:wrap-anywhere">
          {t('slicer.sliced.title', { name: file.name })}
        </ModalHeading>
      </ModalHeader>
      <ModalBody className="pr:flex pr:flex-col pr:gap-3">
        <p className="pr:text-sm pr:text-muted">{t('slicer.sliced.text')}</p>
        <SelectableCardList
          aria-label={t('slicer.sliced.title', { name: file.name })}
          selectionMode="multiple"
          selectedIds={selected}
          items={file.candidates}
          getItemId={(item) => String(item.printerId)}
          getItemTextValue={(item) => item.name}
          // One that has the file already can always be taken away again.
          isItemDisabled={(item) => !!item.refusal && !file.printerIds.includes(item.printerId)}
          renderItem={(item) => (
            <>
              <span className="pr:font-medium pr:wrap-anywhere">{item.name}</span>
              <span className="pr:text-sm pr:text-muted">
                {item.refusal ? t(`slicer.sliced.refusal.${item.refusal}`) : item.named && t('slicer.sliced.named')}
              </span>
            </>
          )}
          onSelectionChange={setSelected}
        />
        {error && <StatusAlert role="alert" status="danger" title={error} />}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" isDisabled={busy} onPress={() => void onClose()}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" isDisabled={chosen.length === 0} isPending={busy} onPress={() => void save()}>
          {t(isNew ? 'slicer.sliced.keep' : 'common.save')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
