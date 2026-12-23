import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { SsoProvider, useGetAllSsoProviders } from '@attraccess/react-query-client';
import { DeleteSSOProviderModal } from './DeleteSSOProviderModal';
import { SSOProvidersTable } from './SSOProvidersTable';
import en from './en.json';
import de from './de.json';
import { ssoProviderPath } from './ssoProviderPath';

export const SSOProvidersList = () => {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { data: providers, error } = useGetAllSsoProviders();
  const [providerToDelete, setProviderToDelete] = useState<SsoProvider | null>(null);

  const handleEdit = useCallback(
    (provider: SsoProvider) => {
      navigate(ssoProviderPath(provider.id));
    },
    [navigate],
  );

  if (error) {
    return <div className="text-red-500 p-4">{t('errorLoading')}</div>;
  }

  return (
    <>
      <SSOProvidersTable providers={providers ?? []} onEdit={handleEdit} onDelete={setProviderToDelete} />
      {providerToDelete ? (
        <DeleteSSOProviderModal provider={providerToDelete} onClose={() => setProviderToDelete(null)} />
      ) : null}
    </>
  );
};
