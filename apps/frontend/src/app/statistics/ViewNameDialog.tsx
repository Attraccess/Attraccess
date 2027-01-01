import { Button, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import {
  FieldError,
  Form,
  Input,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  TextField,
} from '@heroui/react';
import { FormEvent, ReactNode, useRef, useState } from 'react';
import de from './de.json';
import en from './en.json';

const NAME_MAX_LENGTH = 100;

interface ViewNameDialogProps {
  title: string;
  initialName: string;
  /** Stores the name; a rejection keeps the dialog open and says what is wrong. */
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
  /** What is saved. */
  children?: ReactNode;
}

/** Asks for the name of a saved view. Mounted only while it is shown. */
export function ViewNameDialog({ title, initialName, onSave, onClose, children }: Readonly<ViewNameDialogProps>) {
  const { t } = useTranslations({ de, en });
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);
  // A second press arrives before the button is pending.
  const isBusy = useRef(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy.current) return;
    if (!name.trim()) return setError(t('views.nameRequired'));
    isBusy.current = true;
    setIsSaving(true);
    try {
      await onSave(name.trim());
      onClose();
    } catch (failure) {
      const status = failure instanceof ApiError ? failure.status : undefined;
      if (status === 409) setError(t('views.nameTaken'));
      else setError(t(status === 422 ? 'views.limit' : 'views.saveError'));
      isBusy.current = false;
      setIsSaving(false);
    }
  };

  return (
    <StandardModal isOpen onOpenChange={(open) => !open && !isSaving && onClose()}>
      <ModalHeader>
        <ModalHeading>{title}</ModalHeading>
      </ModalHeader>
      {/* Without a box of its own, so the modal spaces header, body and footer. */}
      <Form onSubmit={save} className="contents" data-cy="statistics-view-dialog">
        <ModalBody className="flex flex-col gap-3">
          <TextField
            autoFocus
            value={name}
            onChange={(next) => {
              setName(next);
              setError(undefined);
            }}
            isInvalid={!!error}
            maxLength={NAME_MAX_LENGTH}
          >
            <Label>{t('views.name')}</Label>
            <Input data-cy="statistics-view-name" />
            <FieldError>{error}</FieldError>
          </TextField>
          {children}
        </ModalBody>
        <ModalFooter>
          <Button variant="tertiary" onPress={onClose} isDisabled={isSaving}>
            {t('views.cancel')}
          </Button>
          <Button type="submit" variant="primary" isPending={isSaving} data-cy="statistics-view-save">
            {t('views.save')}
          </Button>
        </ModalFooter>
      </Form>
    </StandardModal>
  );
}
