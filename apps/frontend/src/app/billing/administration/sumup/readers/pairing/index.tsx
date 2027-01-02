import en from './en.json';
import de from './de.json';
import { Button, PasswordInput, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  Form,
  TextField,
  Label,
  Input,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  useOverlayState,
} from '@heroui/react';
import { useCallback, useRef, useState } from 'react';
import { useGetSumUpReadersKey, usePairSumUpReader } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import API_ERROR_TRANSLATIONS_DE from '../../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../../global-translations/api-errors.en.json';

interface Props {
  children: (onOpen: () => void) => React.ReactNode;
}

export function SumUpReadersPairing(props: Props) {
  const { children } = props;
  const { t, tExists } = useTranslations({
    en: {
      ...en,
      api: API_ERROR_TRANSLATIONS_EN,
    },
    de: {
      ...de,
      api: API_ERROR_TRANSLATIONS_DE,
    },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { isOpen, open, setOpen, close } = useOverlayState();
  // A ref, not the pending state: Enter can submit again before the pending state is rendered.
  const inFlight = useRef(false);
  const { mutate: pairReader, isPending: isPairingReader } = usePairSumUpReader(undefined, {
    onSuccess: () => {
      toast.success({
        title: t('success.toast.title'),
        description: t('success.toast.description'),
      });
      queryClient.invalidateQueries({ queryKey: [useGetSumUpReadersKey] });
      close();
    },
    onError: (error: Error) => {
      toast.apiError({
        error,
        t,
        tExists,
        baseTranslationKey: 'api',
      });
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const [pairingCode, setPairingCode] = useState('');
  const [name, setName] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  const onSubmit = useCallback(() => {
    if (inFlight.current || !formRef.current?.checkValidity()) {
      return;
    }
    inFlight.current = true;

    pairReader({
      body: {
        pairingCode,
        name,
      },
    });
  }, [pairingCode, name, pairReader]);

  return (
    <>
      {children(open)}

      <StandardModal isOpen={isOpen} onOpenChange={setOpen} size="md">
        {({ close }) => (
          <>
            <ModalHeader>
              <ModalHeading>{t('title')}</ModalHeading>
              <p className="text-sm text-muted">{t('subtitle')}</p>
            </ModalHeader>
            <ModalBody>
              <Form
                onSubmit={(event) => {
                  event.preventDefault();
                  onSubmit();
                }}
                ref={formRef}
                className="flex flex-col gap-4"
              >
                <PasswordInput
                  label={t('inputs.pairingCode')}
                  value={pairingCode}
                  onChange={setPairingCode}
                  autoComplete="off"
                  isRequired
                  minLength={8}
                  maxLength={9}
                />

                <TextField value={name} onChange={setName} isRequired>
                  <Label>{t('inputs.name')}</Label>
                  <Input autoComplete="off" />
                </TextField>

                <input type="submit" hidden />
              </Form>
            </ModalBody>

            <ModalFooter>
              <Button variant="secondary" onPress={close}>
                {t('actions.cancel')}
              </Button>
              <Button variant="primary" onPress={onSubmit} isPending={isPairingReader}>
                {t('actions.pair')}
              </Button>
            </ModalFooter>
          </>
        )}
      </StandardModal>
    </>
  );
}
