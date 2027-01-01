import { useState } from 'react';
import { PlusIcon } from 'lucide-react';
import { Button, useDataTableQuery, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError, useAddLicenseKey, useListLicenseKeys, useRemoveLicenseKey } from '@attraccess/react-query-client';
import { CommunityLicenseButton } from '../../../../../components/CommunityLicenseButton';
import { useToastMessage } from '../../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../../utils/apiError';
import { SettingsRow } from '../../../components/SettingsRow';
import { AddLicenseKeyDialog } from './AddLicenseKeyDialog';
import { LicenseKeyTable } from './LicenseKeyTable';
import { addLicenseKeyErrorText } from './licenseKeyText';
import { useRefreshLicenseQueries } from './useRefreshLicenseQueries';
import en from './en.json';
import de from './de.json';

/** The stored license keys with add and remove. Every change is saved at once, apart from the page's save bar. */
export function LicenseKeys() {
  const { t, tExists } = useTranslations({ en, de });
  const toast = useToastMessage();
  const refresh = useRefreshLicenseQueries();
  const [isAdding, setIsAdding] = useState(false);

  const licenseKeysQuery = useListLicenseKeys();
  const { data: licenseKeys, isError, isFetching, refetch } = licenseKeysQuery;
  // Keeps the error of a failed load while the retry fetches again.
  const { isLoading, error: loadError } = useDataTableQuery(licenseKeysQuery, {
    errorMessage: { title: t('loadFailed') },
  });
  const { mutate: addCommunityKey, isPending: isAddingCommunityKey } = useAddLicenseKey(undefined, {
    onSuccess() {
      void refresh();
      toast.success({ title: t('add.success') });
    },
    onError(error) {
      toast.error({ title: t('add.failed'), description: addLicenseKeyErrorText(t, tExists, error as Error) });
    },
  });
  const { mutateAsync: removeKey } = useRemoveLicenseKey(undefined, {
    onSuccess() {
      toast.success({ title: t('remove.success') });
    },
    onError(error) {
      toast.error({ title: t('remove.failed'), description: getApiErrorMessage(error as ApiError) });
    },
    // Also after a failure: the key may already be gone.
    onSettled() {
      void refresh();
    },
  });

  return (
    <SettingsRow stacked label={t('label')} hint={t('hint')}>
      <div className="flex w-full min-w-0 flex-col gap-3">
        <LicenseKeyTable
          licenseKeys={licenseKeys}
          isLoading={isLoading}
          // The second case is a failed refresh of an empty list, which must not read as "no keys".
          error={
            loadError ??
            (isError ? { title: t('loadFailed'), onRetry: () => void refetch(), isRetrying: isFetching } : null)
          }
          onRemove={(id) => removeKey({ path: { id } })}
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onPress={() => setIsAdding(true)}>
            <PlusIcon size={16} />
            {t('add.button')}
          </Button>
          <CommunityLicenseButton
            isDisabled={!licenseKeys || isAddingCommunityKey || licenseKeys.some((key) => key.kind === 'nonProfit')}
            onAccept={(key) => addCommunityKey({ body: { key } })}
          />
        </div>
      </div>
      <AddLicenseKeyDialog isOpen={isAdding} onClose={() => setIsAdding(false)} />
    </SettingsRow>
  );
}
