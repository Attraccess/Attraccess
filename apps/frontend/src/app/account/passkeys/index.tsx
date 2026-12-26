import { useCallback, useState } from 'react';
import { Input, Label, Skeleton, TextField } from '@heroui/react';
import { KeyRound, Trash2 } from 'lucide-react';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import {
  Button,
  DataTable,
  DataTableColumn,
  DateTimeDisplay,
  TableRowActions,
  useTranslations,
  useDataTableQuery,
  StatusAlert,
} from '@attraccess/plugins-frontend-ui';
import {
  type ApiError,
  useDeletePasskey,
  useListPasskeys,
  type Passkey,
  verifyPasskeyRegistration,
  getPasskeyRegistrationOptions,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import { isPasskeyPromptDismissed } from '../../../utils/isPasskeyPromptDismissed';
import { IdentityCheck } from '../identity-check/IdentityCheck';
import { useIdentityCheck } from '../identity-check/useIdentityCheck';
import en from './en.json';
import de from './de.json';

export function PasskeysCard() {
  const { t, tExists } = useTranslations({
    en: {
      ...en,
      apiErrors: { ...API_ERROR_TRANSLATIONS_EN, generic: { title: en.errors.addFailed, description: '' } },
    },
    de: {
      ...de,
      apiErrors: { ...API_ERROR_TRANSLATIONS_DE, generic: { title: de.errors.addFailed, description: '' } },
    },
  });
  const { showToast, apiError: showApiError } = useToastMessage();
  const identityCheck = useIdentityCheck();
  const { reset: resetIdentityCheck } = identityCheck;
  const passkeysQuery = useListPasskeys();
  const { data: passkeys, refetch } = passkeysQuery;
  const { isLoading, error } = useDataTableQuery(passkeysQuery);

  const [name, setName] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);

  const { mutateAsync: deletePasskey, isPending: isDeleting } = useDeletePasskey();

  const handleRegister = async () => {
    setIsRegistering(true);

    try {
      const { options } = await getPasskeyRegistrationOptions({
        body: identityCheck.body,
        throwOnError: true,
      }).then(({ data }) => data);
      const response = await startRegistration({
        optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });

      await verifyPasskeyRegistration({
        body: {
          response: response as unknown as Record<string, unknown>,
          name: name.trim() || undefined,
        },
        throwOnError: true,
      }).then(({ data }) => data);

      setName('');
      await refetch();
      showToast({ title: t('success.added'), type: 'success' });
    } catch (error) {
      if (isPasskeyPromptDismissed(error)) return;
      console.error('Failed to register passkey', error);
      showApiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    } finally {
      resetIdentityCheck();
      setIsRegistering(false);
    }
  };

  const handleDelete = useCallback(
    async (passkey: Passkey) => {
      try {
        await deletePasskey({ path: { id: passkey.id } });
        await refetch();
        // The deleted passkey may have been the last one the check could ask for.
        resetIdentityCheck();
        showToast({ title: t('success.deleted'), type: 'success' });
      } catch (error) {
        console.error('Failed to delete passkey', error);
        showToast({ title: t('errors.deleteFailed'), type: 'error' });
        throw error;
      }
    },
    [deletePasskey, refetch, resetIdentityCheck, showToast, t],
  );

  const columns: DataTableColumn<Passkey>[] = [
    {
      id: 'name',
      header: t('columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (passkey) => passkey.name,
      cell: (passkey) => passkey.name,
    },
    {
      id: 'lastUsed',
      header: t('columns.lastUsed'),
      sortable: true,
      sortValue: (passkey) => (passkey.lastUsedAt ? new Date(passkey.lastUsedAt) : null),
      cell: (passkey) => (passkey.lastUsedAt ? <DateTimeDisplay date={passkey.lastUsedAt} /> : t('neverUsed')),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (passkey) => (
        <TableRowActions
          itemName={passkey.name}
          actions={[
            {
              key: 'delete',
              label: t('actions.delete'),
              icon: Trash2,
              tone: 'danger',
              isDisabled: isDeleting,
              onPress: () => handleDelete(passkey),
              confirm: {
                title: t('deleteConfirm.title', { name: passkey.name }),
                message: t('deleteConfirm.message'),
                confirmDataCy: `passkey-delete-confirm-${passkey.id}`,
              },
              'data-cy': `passkey-delete-${passkey.id}`,
            },
          ]}
        />
      ),
    },
  ];

  if (!browserSupportsWebAuthn()) {
    return null;
  }

  if (isLoading) {
    return <Skeleton className="w-full h-10" />;
  }

  return (
    <div className="flex flex-col gap-4" data-cy="passkeys-card">
      <div>
        <div className="text-sm font-medium">{t('title')}</div>
        <div className="text-sm text-default-500">{t('description')}</div>
      </div>

      {passkeysQuery.isError && passkeys !== undefined && (
        <StatusAlert status="warning" role="alert" title={t('refreshError')} />
      )}

      <DataTable
        aria-label={t('title')}
        columns={columns}
        rows={passkeys}
        error={error}
        search
        urlPrefix="passkeys"
        dependencies={[isDeleting]}
        rowProps={(passkey) => ({ 'data-cy': `passkey-item-${passkey.id}` })}
        emptyMessage={t('empty')}
        data-cy="passkeys-table"
      />

      <TextField value={name} onChange={setName} isDisabled={isRegistering}>
        <Label>{t('nameLabel')}</Label>
        <Input placeholder={t('namePlaceholder')} data-cy="passkey-name-input" />
      </TextField>

      <IdentityCheck state={identityCheck} section="passkeys" />

      <Button
        onPress={handleRegister}
        isPending={isRegistering}
        isDisabled={isRegistering || !identityCheck.isReady}
        data-cy="passkey-add-button"
      >
        <KeyRound size={16} />
        {t('actions.add')}
      </Button>
    </div>
  );
}
