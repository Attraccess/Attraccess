import { useEffect, useMemo } from 'react';
import { Skeleton } from '@heroui/react';
import { DataTable, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useListMcpOAuthGrants, useListPermissions, useRevokeMcpOAuthGrant } from '@attraccess/react-query-client';
import type { McpOAuthGrantDto } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import { useRbacCatalogTranslations } from '../../../hooks/useRbacCatalogTranslations';
import { useMcpGrantColumns } from './useMcpGrantColumns';
import en from './en.json';
import de from './de.json';

interface McpGrantsCardProps {
  /** OAuth sign-in works on this deployment. Without it the card only shows up while old grants exist. */
  oauthEnabled: boolean;
}

/** The AI apps the user connected through OAuth, with their permissions, and a way to revoke each one. */
export function McpGrantsCard({ oauthEnabled }: McpGrantsCardProps) {
  const { t } = useTranslations({ en, de });
  const { showToast } = useToastMessage();
  const { permissionLabel } = useRbacCatalogTranslations();
  const {
    data: grants,
    isPending,
    isError,
    refetch,
  } = useListMcpOAuthGrants<McpOAuthGrantDto[]>({}, undefined, { retry: false });
  const { mutateAsync: revokeGrant, isPending: isRevoking } = useRevokeMcpOAuthGrant();
  // Plugin permissions are named by the catalog entry, not by their key.
  const { data: catalog } = useListPermissions();
  const labelOf = useMemo(() => {
    const byKey = new Map((catalog ?? []).map((permission) => [permission.key, permission]));
    return (key: string) => permissionLabel(byKey.get(key) ?? { key });
  }, [catalog, permissionLabel]);

  useEffect(() => {
    if (isError) showToast({ title: t('grants.errors.loadFailed'), type: 'error' });
  }, [isError, showToast, t]);

  const revoke = async (grant: McpOAuthGrantDto) => {
    try {
      await revokeGrant({ path: { grantId: grant.id } });
      void refetch();
      showToast({ title: t('grants.success.revoked'), type: 'success' });
    } catch (error) {
      showToast({ title: t('grants.errors.revokeFailed'), type: 'error' });
      throw error;
    }
  };

  const columns = useMcpGrantColumns({ labelOf, isRevoking, onRevoke: revoke });

  if (isPending) return <Skeleton className="h-10 w-full" />;
  const rows = grants ?? [];
  if (!oauthEnabled && rows.length === 0) return null;

  return (
    <div className="flex flex-col gap-4" data-cy="mcp-grants-card">
      <div>
        <div className="text-sm font-medium">{t('grants.title')}</div>
        <div className="text-sm text-default-500">{t('grants.description')}</div>
      </div>
      <DataTable
        aria-label={t('grants.title')}
        columns={columns}
        rows={rows}
        search
        urlPrefix="grants"
        emptyMessage={t('grants.empty')}
      />
    </div>
  );
}
