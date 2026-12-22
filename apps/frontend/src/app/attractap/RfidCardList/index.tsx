import { useParams, useNavigate } from 'react-router-dom';
import { formatUserDisplayName } from '@attraccess/shared';
import { NotFound } from '../../not-found/index';
import {
  Button,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  ModalHeading,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@heroui/react';
import { useEffect, useState, useCallback } from 'react';
import {
  DataTable,
  PageAction,
  PageHeader,
  StandardDrawer,
  StandardModal,
  useTranslations,
  useDataTableQuery,
  StatusAlert,
} from '@attraccess/plugins-frontend-ui';
import {
  useGetAllCards,
  useGetOneUserById,
  useEnrollNfcCard,
  useResetNfcCard,
  ApiError,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import de from './de.json';
import en from './en.json';
import { PlusIcon, ServerIcon, XIcon } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { AttractapSelect } from '../AttractapSelect/index';
import { useNfcCardColumns } from './useNfcCardColumns';
import { ModuleLicenseGate } from '../../../components/licenseRefusal/ModuleLicenseGate';

export interface EnrollNfcCardProps {
  children: (onOpen: () => void) => React.ReactNode;
  userId?: number;
}

/**
 * The server refuses a card operation with a code (READER_OFFLINE, READER_BUSY,
 * READER_FIRMWARE_UPDATE_REQUIRED, READER_NOT_ALLOWED_TO_WRITE_CARDS) that the shared API error
 * translations turn into a reason the user can act on.
 */
function useCardOperationErrorToast() {
  const { t, tExists } = useTranslations({
    en: { api: API_ERROR_TRANSLATIONS_EN },
    de: { api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  return useCallback(
    (error: unknown) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
    [toast, t, tExists],
  );
}

export const EnrollNfcCard = ({ children, userId }: EnrollNfcCardProps) => {
  const { t } = useTranslations({
    de,
    en,
  });

  const [show, setShow] = useState(false);
  const [readerId, setReaderId] = useState<number | null>(null);

  const close = useCallback(() => setShow(false), []);
  const showError = useCardOperationErrorToast();
  const { mutate: enrollNfcCardMutation, isPending } = useEnrollNfcCard(undefined, {
    onSuccess: close,
    onError: showError,
  });

  const enrollNfcCard = useCallback(() => {
    if (!readerId) {
      return;
    }

    enrollNfcCardMutation({ body: { readerId, ...(userId !== undefined ? { userId } : {}) } });
  }, [readerId, enrollNfcCardMutation, userId]);

  return (
    <>
      {children(() => setShow(true))}
      <StandardDrawer
        isOpen={show}
        dialogProps={{ 'aria-label': t('enrollModal.title') }}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DrawerHeader>
          <div className="flex w-full items-start justify-between gap-3">
            <DrawerHeading className="text-lg font-semibold">{t('enrollModal.title')}</DrawerHeading>
            <Button isIconOnly variant="ghost" aria-label={t('enrollModal.cancel')} onPress={close}>
              <XIcon size={16} />
            </Button>
          </div>
        </DrawerHeader>
        <DrawerBody>
          <p>{t('enrollModal.description')}</p>
          <AttractapSelect
            label={t('enrollModal.readerLabel')}
            placeholder={t('enrollModal.readerPlaceholder')}
            selection={readerId}
            onSelectionChange={(readerId) => setReaderId(readerId ?? null)}
            data-cy="enroll-nfc-card-modal-reader-select"
            requiredCapabilities={{ cardEnrollment: true }}
            forCardWriting
          />
        </DrawerBody>
        <DrawerFooter>
          <Button variant="secondary" onPress={close} data-cy="enroll-nfc-card-modal-cancel-button">
            {t('enrollModal.cancel')}
          </Button>
          <Button
            variant="primary"
            isDisabled={!readerId || isPending}
            isPending={isPending}
            onPress={enrollNfcCard}
            data-cy="enroll-nfc-card-modal-enroll-button"
          >
            {t('enrollModal.enroll')}
          </Button>
        </DrawerFooter>
      </StandardDrawer>
    </>
  );
};

export interface DeleteModalProps {
  show: boolean;
  close: () => void;
  cardId: number | null;
}

export const NfcCardDeleteModal = (props: DeleteModalProps) => {
  const { t } = useTranslations({
    de,
    en,
  });

  const [readerId, setReaderId] = useState<number | null>(null);

  const showError = useCardOperationErrorToast();
  const { mutate: resetNfcCard, isPending } = useResetNfcCard(undefined, {
    onSuccess: props.close,
    onError: showError,
  });

  const deleteCard = useCallback(() => {
    if (!props.cardId || !readerId) {
      return;
    }

    resetNfcCard({ body: { readerId, cardId: props.cardId } });
  }, [props.cardId, resetNfcCard, readerId]);

  return (
    <StandardModal
      isOpen={props.show}
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
      data-cy="nfc-card-delete-modal"
      size="md"
      dialogProps={{ 'aria-label': t('nfcCardsTable.deleteModal.title') }}
    >
      {({ close }) => (
        <>
          <ModalHeader>
            <ModalHeading>{t('nfcCardsTable.deleteModal.title')}</ModalHeading>
          </ModalHeader>
          <ModalBody>
            <p>{t('nfcCardsTable.deleteModal.description', { id: props.cardId })}</p>
            <AttractapSelect
              label={t('nfcCardsTable.deleteModal.readerLabel')}
              placeholder={t('nfcCardsTable.deleteModal.readerPlaceholder')}
              selection={readerId}
              onSelectionChange={(readerId) => setReaderId(readerId ?? null)}
              data-cy="nfc-card-delete-modal-reader-select"
              forCardWriting
            />
          </ModalBody>
          <ModalFooter>
            <Button onPress={close} data-cy="nfc-card-delete-modal-cancel-button">
              {t('nfcCardsTable.deleteModal.cancel')}
            </Button>
            <Button
              variant="danger"
              isDisabled={!readerId || isPending}
              isPending={isPending}
              onPress={deleteCard}
              data-cy="nfc-card-delete-modal-delete-button"
            >
              {t('nfcCardsTable.deleteModal.delete')}
            </Button>
          </ModalFooter>
        </>
      )}
    </StandardModal>
  );
};

/**
 * The NFC cards, of everyone or of one user. Without the `attractap` module it explains why instead and sends none of
 * the cards' polling requests.
 */
export function RfidCardList({ userId }: { userId?: number }) {
  const { t } = useTranslations({ de, en });
  const { hasPermission } = useAuth();
  // The owner's name needs a user lookup; the unlicensed state makes do with the id and sends no request.
  const isUserPage = userId !== undefined;
  return (
    <ModuleLicenseGate
      module="attractap"
      title={isUserPage ? t('userCards', { name: `#${userId}` }) : t('nfcCards')}
      backTo={isUserPage ? (hasPermission('users.read') ? `/users/${userId}` : '/attractap/nfc-cards') : undefined}
    >
      <NfcCardsTable userId={userId} />
    </ModuleLicenseGate>
  );
}

function NfcCardsTable({ userId }: { userId?: number }) {
  const { t } = useTranslations({
    de,
    en,
  });

  const { hasPermission } = useAuth();
  const canReadUser = hasPermission('users.read');
  const { data: owner } = useGetOneUserById({ path: { id: userId } }, undefined, {
    enabled: userId !== undefined && canReadUser,
  });

  const cardsQuery = useGetAllCards({ query: { userId } }, undefined, {
    refetchInterval: 5000,
    enabled: userId === undefined || hasPermission('users.rfid-cards.manage'),
  });
  const { data: cards, error: cardsError } = cardsQuery;
  const cardsState = useDataTableQuery(cardsQuery, {
    errorMessage: { title: t('errorFetchCards') },
    resetKey: userId,
  });

  const toast = useToastMessage();

  useEffect(() => {
    // The license toast keeps one id per refusal, so the failing polls replace it instead of stacking. Other failures
    // show in the table.
    if (cardsError) toast.licenseRefusal(cardsError);
  }, [cardsError, toast]);

  const [cardToDeleteId, setCardToDeleteId] = useState<number | null>(null);
  const columns = useNfcCardColumns(setCardToDeleteId);

  const navigate = useNavigate();

  return (
    <>
      <PageHeader
        title={
          userId === undefined
            ? t('nfcCards')
            : t('userCards', { name: owner ? formatUserDisplayName(owner) : `#${userId}` })
        }
        backTo={userId === undefined ? undefined : canReadUser ? `/users/${userId}` : '/attractap/nfc-cards'}
        actions={
          [
            {
              key: 'enroll',
              label: t('enroll'),
              icon: <PlusIcon />,
              variant: 'primary',
              dataCy: 'enroll-nfc-card-button-trigger',
              renderTrigger: (triggerProps) => (
                <EnrollNfcCard userId={userId}>
                  {(onOpen) => <Button {...triggerProps} onPress={onOpen} />}
                </EnrollNfcCard>
              ),
            },
            {
              key: 'readers',
              label: t('readers'),
              icon: <ServerIcon />,
              isHidden: !hasPermission('resources.update'),
              onPress: () => navigate('/attractap/readers'),
            },
          ] satisfies PageAction[]
        }
      />

      <NfcCardDeleteModal
        show={cardToDeleteId !== null}
        close={() => setCardToDeleteId(null)}
        cardId={cardToDeleteId}
      />

      {cardsError && cards && (
        <div className="mb-4">
          <StatusAlert status="warning" role="status" title={t('refreshError')} />
        </div>
      )}

      <DataTable
        aria-label={t('nfcCards')}
        columns={columns}
        rows={cards}
        {...cardsState}
        search
        data-cy="nfc-card-list-table"
      />
    </>
  );
}

export function UserRfidCardsPage() {
  const { id } = useParams<{ id: string }>();
  if (!/^\d+$/.test(id ?? '') || Number(id) <= 0) return <NotFound />;
  return <RfidCardList key={id} userId={Number(id)} />;
}
