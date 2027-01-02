// Columns of the user management table; the sortable ones are those the users API sorts by
// FEATURE: the user list sorts across all pages
import { AttraccessUser, type ServerDataTableColumn, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Chip, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { KeyIcon, ShieldCheckIcon, ShieldOffIcon } from 'lucide-react';
import { useMemo } from 'react';
import { SsoProvider, useListRoles, User, UserRole, UserSortField } from '@attraccess/react-query-client';
import { useRbacCatalogTranslations } from '../../../hooks/useRbacCatalogTranslations';
import { useSsoProviders } from '../useSsoProviders';
import { getSsoAuthenticationDetails } from '../../../components/userNameForm/getSsoAuthenticationDetails';
import en from '../en.json';
import de from '../de.json';
import { useModuleLicense } from '../../../components/licenseRefusal/useModuleLicense';

// Role keys that are considered "default" and not worth showing in the list
export const DEFAULT_ROLE_KEYS = new Set(['user']);

/** The elevated (non-default) roles of a user, each once. */
function elevatedRolesOf(user: User) {
  return ((user.userRoles ?? []) as UserRole[])
    .filter((assignment) => assignment.role && !DEFAULT_ROLE_KEYS.has(assignment.role.key))
    .reduce<{ id: number; name: string; key: string }[]>((roles, assignment) => {
      if (assignment.role && !roles.some((role) => role.id === assignment.role?.id)) {
        roles.push({ id: assignment.role.id, name: assignment.role.name, key: assignment.role.key });
      }
      return roles;
    }, []);
}

/** The sortable columns' ids are the users API's sort fields (`UserSortField`). */
export function useUserTableColumns(): ServerDataTableColumn<User, `${UserSortField}`>[] {
  const { t } = useTranslations({ en, de });
  const { roleName } = useRbacCatalogTranslations();
  // Loaded here so the role chips and provider names are ready with the rows.
  useListRoles();
  const hasSso = useModuleLicense('sso').status === 'licensed';
  const ssoProviders = useSsoProviders();
  const providersById = useMemo(
    () => new Map((ssoProviders ?? []).map((provider: SsoProvider) => [provider.id, provider])),
    [ssoProviders],
  );

  const providerNames = (user: User) =>
    getSsoAuthenticationDetails(user)
      .map((detail) => {
        const provider = detail.providerId ? providersById.get(detail.providerId) : undefined;
        if (provider?.name) return provider.name;
        if (detail.providerType && detail.providerId) return `${detail.providerType} #${detail.providerId}`;
        return detail.providerType ?? '';
      })
      .filter((value) => value.length > 0)
      .join(', ');

  const columns: ServerDataTableColumn<User, `${UserSortField}`>[] = [
    {
      id: 'isEmailVerified',
      header: t('table.columns.isEmailVerified'),
      width: '0',
      className: 'hidden md:table-cell',
      cell: (user) => (user.isEmailVerified ? <ShieldCheckIcon /> : <ShieldOffIcon />),
    },
    { id: 'id', header: t('table.columns.id'), sortable: true, width: '0', cell: (user) => user.id },
    {
      id: 'name',
      header: t('table.columns.name'),
      isRowHeader: true,
      sortable: true,
      cell: (user) =>
        user.isDisabled ? (
          <div className="flex flex-wrap items-center gap-2">
            <AttraccessUser user={user} />
            <Chip size="sm" color="danger" variant="soft" data-cy={`user-disabled-chip-${user.id}`}>
              {t('table.disabled')}
            </Chip>
          </div>
        ) : (
          <AttraccessUser user={user} />
        ),
    },
    {
      id: 'externalIdentifier',
      header: t('table.columns.externalIdentifier'),
      sortable: true,
      className: 'hidden md:table-cell',
      cell: (user) => user.externalIdentifier,
    },
    {
      id: 'roles',
      header: t('table.columns.roles'),
      className: 'hidden lg:table-cell',
      cell: (user) => {
        const roles = elevatedRolesOf(user);
        if (roles.length === 0) return <span className="text-xs text-default-400">{t('table.noRoles')}</span>;
        return (
          <div className="flex flex-wrap gap-1">
            {roles.map((role) => (
              <Chip key={role.id} size="sm" color="accent" variant="secondary" data-cy={`user-role-chip-${role.key}`}>
                {roleName(role)}
              </Chip>
            ))}
          </div>
        );
      },
    },
    {
      id: 'ssoLinked',
      header: t('table.columns.ssoLinked'),
      width: '0',
      className: 'text-center',
      cell: (user) => {
        if (getSsoAuthenticationDetails(user).length === 0) return <span className="text-default-300">-</span>;
        return (
          <Tooltip>
            <TooltipTrigger tabIndex={0}>
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary-100 text-primary-700">
                <KeyIcon className="w-3.5 h-3.5" />
              </span>
            </TooltipTrigger>
            <TooltipContent showArrow>{t('table.ssoLinked', { providers: providerNames(user) || '-' })}</TooltipContent>
          </Tooltip>
        );
      },
    },
  ];
  // The link itself is kept; without the SSO module it is not shown.
  return columns.filter((column) => hasSso || column.id !== 'ssoLinked');
}
