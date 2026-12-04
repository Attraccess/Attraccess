import { useState } from 'react';
import { Button, Form, ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { PasswordInput, StandardModal, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAddLicenseKey } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import { addLicenseKeyErrorText } from './licenseKeyText';
import { useRefreshLicenseQueries } from './useRefreshLicenseQueries';
import en from './en.json';
import de from './de.json';

const FORM_ID = 'add-license-key-form';

interface AddLicenseKeyDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AddLicenseKeyDialog({ isOpen, onClose }: Readonly<AddLicenseKeyDialogProps>) {
  return (
    <StandardModal isOpen={isOpen} onOpenChange={(open) => !open && onClose()} size="md">
      {/* Mounted only while open: the entered key does not outlive the dialog. */}
      {() => <AddLicenseKeyForm onClose={onClose} />}
    </StandardModal>
  );
}

function AddLicenseKeyForm({ onClose }: Readonly<{ onClose: () => void }>) {
  const { t, tExists } = useTranslations({ en, de });
  const toast = useToastMessage();
  const refresh = useRefreshLicenseQueries();
  const [licenseKey, setLicenseKey] = useState('');

  const { mutate, isPending, error } = useAddLicenseKey(undefined, {
    onSuccess() {
      void refresh();
      toast.success({ title: t('add.success') });
      onClose();
    },
  });

  const submit = () => {
    const key = licenseKey.trim();
    if (key && !isPending) mutate({ body: { key } });
  };

  return (
    <>
      <ModalHeader>
        <ModalHeading>{t('add.title')}</ModalHeading>
      </ModalHeader>
      <ModalBody>
        <Form
          id={FORM_ID}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <PasswordInput
            autoFocus
            fullWidth
            label={t('add.inputLabel')}
            description={t('add.inputDescription')}
            autoComplete="off"
            // Read-only, not disabled: a disabled field would drop the focus, also after a rejected key.
            isReadOnly={isPending}
            value={licenseKey}
            onChange={setLicenseKey}
          />
          {error ? (
            <div role="alert">
              <StatusAlert status="danger">{addLicenseKeyErrorText(t, tExists, error as Error)}</StatusAlert>
            </div>
          ) : null}
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button variant="ghost" onPress={onClose} isDisabled={isPending}>
          {t('add.cancel')}
        </Button>
        <Button type="submit" form={FORM_ID} isPending={isPending} isDisabled={!licenseKey.trim()}>
          {t('add.submit')}
        </Button>
      </ModalFooter>
    </>
  );
}
