import { useState } from 'react';
import { Spinner } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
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

  const { data: licenseKeys, isError } = useListLicenseKeys();
  const { mutate: addCommunityKey, isPending: isAddingCommunityKey } = useAddLicenseKey(undefined, {
    onSuccess() {
      void refresh();
      toast.success({ title: t('add.success') });
    },
    onError(error) {
      toast.error({ title: addLicenseKeyErrorText(t, tExists, error as Error) });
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

  const content = () => {
    if (isError) return <StatusAlert status="danger">{t('loadFailed')}</StatusAlert>;
    if (!licenseKeys) {
      return (
        <div className="flex items-center gap-2 text-sm text-muted">
          <Spinner />
          {t('loading')}
        </div>
      );
    }
    if (licenseKeys.length === 0) return <p className="text-sm text-muted">{t('empty')}</p>;
    return <LicenseKeyTable licenseKeys={licenseKeys} onRemove={(id) => removeKey({ path: { id } })} />;
  };

  return (
    <SettingsRow stacked label={t('label')} hint={t('hint')}>
      <div className="flex w-full min-w-0 flex-col gap-3">
        {content()}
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
