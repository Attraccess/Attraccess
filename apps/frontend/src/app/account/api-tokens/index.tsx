import { LocaleDateField } from '../../../components/localeDateField';
import { Input, Label, Skeleton, TextField } from '@heroui/react';
import { Copy, KeyRound, X } from 'lucide-react';
import { Button, DataTable, useServerTableQuery, useTranslations, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { PermissionPicker } from '../../../components/permissionPicker/index';
import { useMemo, useState } from 'react';
import { useToastMessage } from '../../../components/toastProvider';
import { useRbacCatalogTranslations } from '../../../hooks/useRbacCatalogTranslations';
import {
  useCreateApiToken,
  useListApiTokens,
  useRevokeApiToken,
  useListPermissions,
} from '@attraccess/react-query-client';
import { useApiTokenColumns } from './useApiTokenColumns';
import en from './en.json';
import de from './de.json';

export interface ApiToken {
  id: number;
  name: string;
  permissionKeys: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface ApiTokenPage {
  data: ApiToken[];
  total: number;
  page: number;
  limit: number;
}

export interface CreatedApiToken extends ApiToken {
  token: string;
}

export const PAGE_SIZE = 10;

export function ApiTokensCard({ availablePermissions }: { availablePermissions: string[] }) {
  const { t } = useTranslations({ en, de });
  const { showToast } = useToastMessage();
  const { permissionLabel, permissionDescription, permissionCategory } = useRbacCatalogTranslations();
  const { data: allPermissions } = useListPermissions();
  const [name, setName] = useState('');
  const [permissionKeys, setPermissionKeys] = useState<Set<string>>(() => new Set());
  const [expiresAt, setExpiresAt] = useState('');
  const [expiryValid, setExpiryValid] = useState(true);
  const [secret, setSecret] = useState<string | null>(null);
  const { mutateAsync: createApiToken, isPending: isCreating } = useCreateApiToken<CreatedApiToken>();
  const { mutateAsync: revokeApiToken, isPending: isRevoking } = useRevokeApiToken();
  const columns = useApiTokenColumns({ isRevoking, onRevoke: (token) => revokeToken(token) });
  // The account page shows several tables, so the URL params of this one are prefixed.
  const {
    state: table,
    result: tokenList,
    tableProps,
  } = useServerTableQuery(useListApiTokens<ApiTokenPage>, {
    columns,
    prefix: 'tokens',
    pageSize: PAGE_SIZE,
    search: true,
    errorMessage: { title: t('errors.loadFailed') },
  });
  const { page, setPage } = table;
  const { data: tokenPage, refetch: refetchTokens } = tokenList;
  const isRefreshFailed = tokenList.isError && tokenPage !== undefined;
  // Only the first load replaces the card: a retry or another search must not hide the form or a just-created secret.
  const [isCardShown, setIsCardShown] = useState(false);
  const isFirstLoad = !isCardShown && tokenList.isPending && !tableProps.error;
  if (!isCardShown && !isFirstLoad) setIsCardShown(true);
  const availablePermissionDetails = useMemo(
    () => (allPermissions ?? []).filter((permission) => availablePermissions.includes(permission.key)),
    [allPermissions, availablePermissions],
  );

  const createToken = async () => {
    if (!expiryValid) return;
    try {
      const created = await createApiToken({
        body: {
          name: name.trim(),
          permissionKeys: [...permissionKeys],
          expiresAt: expiresAt ? new Date(`${expiresAt}T00:00:00`).toISOString() : undefined,
        },
      });
      setSecret(created.token);
      if (page === 1) void refetchTokens();
      else setPage(1);
      setName('');
      setPermissionKeys(new Set());
      setExpiresAt('');
      showToast({ title: t('success.created'), type: 'success' });
    } catch {
      showToast({ title: t('errors.createFailed'), type: 'error' });
    }
  };

  // A row's action calls it, once the list has loaded.
  async function revokeToken(token: ApiToken) {
    try {
      await revokeApiToken({ path: { id: token.id } });
      if (tokenPage?.data.length === 1 && page > 1) setPage(page - 1);
      else void refetchTokens();
      showToast({ title: t('success.revoked'), type: 'success' });
    } catch (error) {
      showToast({ title: t('errors.revokeFailed'), type: 'error' });
      throw error;
    }
  }

  const copySecret = async () => {
    if (!secret) return;
    await navigator.clipboard.writeText(secret);
    showToast({ title: t('success.copied'), type: 'success' });
  };

  if (isFirstLoad) return <Skeleton className="w-full h-10" />;

  return (
    <div className="flex flex-col gap-4" data-cy="api-tokens-card">
      <div>
        <div className="text-sm font-medium">{t('title')}</div>
        <div className="text-sm text-default-500">{t('description')}</div>
      </div>

      {secret && (
        <div className="flex flex-col gap-2 rounded-medium border border-warning p-3" data-cy="api-token-secret">
          <div className="text-sm font-medium">{t('secret.title')}</div>
          <div className="text-sm text-default-500">{t('secret.description')}</div>
          <div className="flex gap-2">
            <Input value={secret} readOnly aria-label={t('secret.title')} />
            <Button variant="ghost" isIconOnly aria-label={t('actions.copy')} onPress={copySecret}>
              <Copy size={16} />
            </Button>
            <Button variant="ghost" isIconOnly aria-label={t('actions.dismiss')} onPress={() => setSecret(null)}>
              <X size={16} />
            </Button>
          </div>
        </div>
      )}

      {isRefreshFailed && <StatusAlert status="warning" role="status" title={t('refreshError')} />}

      <DataTable<ApiToken>
        {...tableProps}
        aria-label={t('title')}
        data-cy="api-tokens-table"
        columns={columns}
        search={{ placeholder: t('searchPlaceholder') }}
        // The warning above covers a failed refresh, also of an empty list.
        error={isRefreshFailed ? null : tableProps.error}
        emptyMessage={t('empty')}
      />

      <TextField value={name} onChange={setName} isDisabled={isCreating}>
        <Label>{t('nameLabel')}</Label>
        <Input placeholder={t('namePlaceholder')} />
      </TextField>
      <div>
        <Label>{t('permissionsLabel')}</Label>
        <PermissionPicker
          permissions={availablePermissionDetails}
          selectedKeys={permissionKeys}
          onChange={(keys) => setPermissionKeys(new Set([...keys].map(String)))}
          label={t('permissionsLabel')}
          placeholder={t('permissionsPlaceholder')}
          searchPlaceholder={t('permissionsSearchPlaceholder')}
          emptyMessage={t('permissionsEmpty')}
          permissionLabel={permissionLabel}
          permissionDescription={permissionDescription}
          permissionCategory={permissionCategory}
          dataCy="api-token-permission-picker"
          isDisabled={isCreating}
          presentation="drawer"
          drawerTitle={t('picker.title')}
          drawerDescription={t('picker.description')}
          drawerApplyLabel={t('picker.apply')}
          drawerCancelLabel={t('picker.cancel')}
          drawerSelectedCount={(selected, total) => t('picker.selectedCount', { selected, total })}
          drawerPreviewLabel={t('picker.previewLabel')}
          drawerEmptyPreview={t('picker.emptyPreview')}
          drawerEditLabel={t('picker.edit')}
          drawerSelectCategoryLabel={t('picker.selectCategory')}
          drawerClearCategoryLabel={t('picker.clearCategory')}
        />
      </div>
      <LocaleDateField
        clearLabel={t('clearExpiry')}
        label={t('expiryLabel')}
        value={expiresAt}
        onChange={setExpiresAt}
        onValidityChange={setExpiryValid}
        errorMessage={t('invalidDate')}
        isDisabled={isCreating}
      />
      <Button
        onPress={createToken}
        isPending={isCreating}
        isDisabled={!name.trim() || permissionKeys.size === 0 || !expiryValid || isCreating}
        data-cy="api-token-create-button"
      >
        <KeyRound size={16} />
        {t('actions.create')}
      </Button>
    </div>
  );
}
