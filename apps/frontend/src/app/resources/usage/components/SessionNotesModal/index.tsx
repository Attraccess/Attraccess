import { ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button } from '@heroui/react';
import { TextArea } from '@heroui/react';
import { StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './translations/en';
import de from './translations/de';

export enum SessionModalMode {
  START = 'start',
  END = 'end',
}

export type SessionNotesModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (notes: string) => void;
  mode: SessionModalMode;
  isSubmitting: boolean;
  /** The typed notes, held by the caller so that they outlive a start or end that did not happen. */
  notes: string;
  onNotesChange: (notes: string) => void;
  /** Instead of the title of the mode. */
  title?: string;
  /** Extra context shown above the notes, e.g. whose session is being ended. */
  description?: string;
};

export const SessionNotesModal = ({
  isOpen,
  onClose,
  onConfirm,
  mode,
  isSubmitting,
  notes,
  onNotesChange,
  title,
  description,
}: SessionNotesModalProps) => {
  const { t } = useTranslations({ en, de });
  return (
    <StandardModal
      isOpen={isOpen}
      onOpenChange={(open) => {
        // As Cancel: closing would not stop a start or end that is under way.
        if (!open && !isSubmitting) onClose();
      }}
      size="md"
    >
      {({ close }) => (
        <>
          <ModalHeader>
            <ModalHeading>
              {title ?? (mode === SessionModalMode.START ? t('title.start') : t('title.end'))}
            </ModalHeading>
          </ModalHeader>

          <ModalBody>
            {description && <p className="text-sm mb-3 break-words">{description}</p>}
            <div className="space-y-2">
              <label htmlFor="notes" className="text-sm font-medium">
                {t('notesLabel')}
              </label>
              <TextArea
                id="notes"
                placeholder={t('notesPlaceholder')}
                value={notes}
                onChange={(e) => onNotesChange(e.target.value)}
                readOnly={isSubmitting}
                className="w-full"
              />
              <p className="text-xs text-gray-500">{t('notesOptional')}</p>
            </div>
          </ModalBody>

          <ModalFooter>
            <Button variant="ghost" onPress={close} isDisabled={isSubmitting}>
              {t('cancel')}
            </Button>
            <Button onPress={() => onConfirm(notes)} isDisabled={isSubmitting}>
              {isSubmitting ? t('processing') : t('confirm')}
            </Button>
          </ModalFooter>
        </>
      )}
    </StandardModal>
  );
};
