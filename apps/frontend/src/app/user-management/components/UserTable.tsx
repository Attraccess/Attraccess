import {
  AttraccessUser,
  EmptyState,
  StatusAlert,
  TableDataLoadingIndicator,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  Button,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableContent,
  TableHeader,
  TableScrollContainer,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@heroui/react';
import { KeyIcon, RotateCwIcon, ShieldCheckIcon, ShieldOffIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PaginatedUsersResponseDto, SsoProvider, useListRoles, User, UserRole } from '@attraccess/react-query-client';
import { useRbacCatalogTranslations } from '../../../hooks/useRbacCatalogTranslations';
import { useSsoProviders } from '../useSsoProviders';
import { getSsoAuthenticationDetails } from '../../../components/userNameForm/getSsoAuthenticationDetails';
import en from '../en.json';
import de from '../de.json';

// Role keys that are considered "default" and not worth showing in the list
export const DEFAULT_ROLE_KEYS = new Set(['user']);

interface UserTableProps {
  searchResult: PaginatedUsersResponseDto | undefined;
  roleIds: number[];
  assignRoleId: number | undefined;
  /** No response for the current page, search and filters has arrived yet. */
  isLoading: boolean;
  /** The current query failed; the body offers a retry instead of claiming there are no users. */
  hasLoadError: boolean;
  isRetrying: boolean;
  onRetry: () => void;
}

export function UserTable({
  searchResult,
  roleIds,
  assignRoleId,
  isLoading,
  hasLoadError,
  isRetrying,
  onRetry,
}: UserTableProps) {
  const { t } = useTranslations({ en, de });
  const { roleName } = useRbacCatalogTranslations();
  const navigate = useNavigate();
  const { data: roles } = useListRoles();
  const ssoProviders = useSsoProviders();
  const providersById = useMemo(
    () => new Map((ssoProviders ?? []).map((provider: SsoProvider) => [provider.id, provider])),
    [ssoProviders],
  );

  return (
    <Table>
      <TableScrollContainer>
        <TableContent aria-label={t('table.ariaLabel')}>
          <TableHeader>
            <TableColumn width="0" className="hidden md:table-cell">
              {t('table.columns.isEmailVerified')}
            </TableColumn>
            <TableColumn width="0">{t('table.columns.id')}</TableColumn>
            <TableColumn isRowHeader>{t('table.columns.name')}</TableColumn>
            <TableColumn className="hidden md:table-cell">{t('table.columns.externalIdentifier')}</TableColumn>
            <TableColumn className="hidden lg:table-cell">{t('table.columns.roles')}</TableColumn>
            <TableColumn width="0" className="text-center">
              {t('table.columns.ssoLinked')}
            </TableColumn>
          </TableHeader>

          <TableBody
            items={(searchResult?.data ?? []) as User[]}
            renderEmptyState={() =>
              isLoading ? (
                <TableDataLoadingIndicator label={t('table.loading')} />
              ) : hasLoadError ? (
                <div className="flex flex-col items-center gap-3 py-4" data-cy="user-management-load-error">
                  <StatusAlert status="danger" title={t('table.loadError.title')}>
                    {t('table.loadError.description')}
                  </StatusAlert>
                  <Button
                    size="sm"
                    variant="secondary"
                    isPending={isRetrying}
                    onPress={onRetry}
                    data-cy="user-management-retry-button"
                  >
                    <RotateCwIcon className="w-4 h-4" />
                    {t('table.loadError.retry')}
                  </Button>
                </div>
              ) : roleIds.length ? (
                <EmptyState
                  message={t('empty.role', {
                    role: roles?.find((role) => role.id === roleIds[0])?.name ?? roleIds[0],
                  })}
                />
              ) : (
                <EmptyState />
              )
            }
          >
            {(user) => {
              const ssoDetails = getSsoAuthenticationDetails(user);
              const ssoProviderNames = ssoDetails
                .map((detail) => {
                  if (detail.providerId) {
                    const provider = providersById.get(detail.providerId);
                    if (provider?.name) {
                      return provider.name;
                    }
                  }
                  if (detail.providerType && detail.providerId) {
                    return `${detail.providerType} #${detail.providerId}`;
                  }
                  return detail.providerType ?? '';
                })
                .filter((value) => value.length > 0)
                .join(', ');
              const isSsoLinked = ssoDetails.length > 0;
              // This view only receives the detailed response because it requires users.read.
              const detailedUser = user as User;

              // Elevated roles (non-default) for display
              const elevatedRoles = ((detailedUser.userRoles ?? []) as UserRole[])
                .filter((ur) => ur.role && !DEFAULT_ROLE_KEYS.has(ur.role.key))
                .reduce<{ id: number; name: string; key: string }[]>((acc, ur) => {
                  if (ur.role && !acc.some((r) => r.id === ur.role?.id)) {
                    acc.push({ id: ur.role.id, name: ur.role.name, key: ur.role.key });
                  }
                  return acc;
                }, []);

              return (
                <TableRow
                  key={user.id}
                  id={user.id}
                  className="cursor-pointer hover:bg-primary-50 transition-bg duration-300"
                  onAction={() =>
                    navigate(assignRoleId ? `/users/${user.id}?assignRoleId=${assignRoleId}` : `/users/${user.id}`)
                  }
                >
                  <TableCell className="hidden md:table-cell">
                    {detailedUser.isEmailVerified ? <ShieldCheckIcon /> : <ShieldOffIcon />}
                  </TableCell>
                  <TableCell>{user.id}</TableCell>
                  <TableCell>
                    <AttraccessUser user={detailedUser} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{detailedUser.externalIdentifier}</TableCell>
                  <TableCell className="hidden lg:table-cell">
                    {elevatedRoles.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {elevatedRoles.map((role) => (
                          <Chip
                            key={role.id}
                            size="sm"
                            color="accent"
                            variant="secondary"
                            data-cy={`user-role-chip-${role.key}`}
                          >
                            {roleName(role)}
                          </Chip>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-default-400">{t('table.noRoles')}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    {isSsoLinked ? (
                      <Tooltip>
                        <TooltipTrigger tabIndex={0}>
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary-100 text-primary-700">
                            <KeyIcon className="w-3.5 h-3.5" />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent showArrow>
                          {t('table.ssoLinked', { providers: ssoProviderNames || '-' })}
                        </TooltipContent>
                      </Tooltip>
                    ) : (
                      <span className="text-default-300">-</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            }}
          </TableBody>
        </TableContent>
      </TableScrollContainer>
    </Table>
  );
}
