import { useMemo } from 'react';
import { Permission, RoleWithUsageDto } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button, Disclosure } from '@heroui/react';
import { CheckIcon, ChevronRightIcon, XIcon } from 'lucide-react';
import { useShownPermissions } from '../../../../../components/permissionPicker/useShownPermissions';
import { groupPermissionsByCategory } from '../../../../../components/permissionPicker/groupPermissionsByCategory';
import { useRbacCatalogTranslations } from '../../../../../hooks/useRbacCatalogTranslations';
import en from './en.json';
import de from './de.json';

interface RolePermissionsOverviewProps {
  permissions: Permission[];
  /** The roles whose permissions count, as currently switched on. */
  roles: RoleWithUsageDto[];
  /** Whether the switches can be saved, which the hint speaks of. */
  isEditable: boolean;
}

/** What the switched-on roles allow together: every permission by category, with the roles that give it. Without those
 * of missing modules. */
export function RolePermissionsOverview({ permissions, roles, isEditable }: Readonly<RolePermissionsOverviewProps>) {
  const { t } = useTranslations({ en, de });
  const { permissionLabel, permissionCategory, roleName } = useRbacCatalogTranslations();
  const isShown = useShownPermissions();

  const categories = useMemo(() => {
    const grouped = groupPermissionsByCategory(
      permissions
        .filter((permission) => isShown(permission.key))
        .map((permission) => ({ ...permission, category: permission.category || '' })),
    );
    return [...grouped.filter(({ category }) => category), ...grouped.filter(({ category }) => !category)];
  }, [permissions, isShown]);

  const grantedBy = (key: string) =>
    roles.filter((role) => role.rolePermissions?.some((rp) => rp.permissionKey === key)).map(roleName);

  return (
    <section className="flex min-w-0 flex-col" data-cy="user-role-permissions">
      <h3 className="font-semibold">{t('allows.title')}</h3>
      {isEditable ? <p className="mb-2 text-sm text-muted">{t('allows.hint')}</p> : null}
      {categories.map(({ category, permissions: items }) => {
        const rows = items.map((permission) => ({ permission, by: grantedBy(permission.key) }));
        const name = category ? permissionCategory(category, items[0]) : t('allows.uncategorized');
        return (
          <Disclosure key={category} className="border-b border-separator">
            <Disclosure.Heading>
              <Button
                slot="trigger"
                variant="ghost"
                fullWidth
                className="h-auto justify-start gap-2 py-2 aria-expanded:[&>svg]:rotate-90"
              >
                <ChevronRightIcon className="size-4 shrink-0 text-muted transition-transform" aria-hidden="true" />
                <span className="flex-1 text-left font-medium wrap-anywhere">{name}</span>
                <span className="text-sm text-muted">
                  {t('allows.count', { granted: rows.filter((row) => row.by.length > 0).length, total: rows.length })}
                </span>
              </Button>
            </Disclosure.Heading>
            <Disclosure.Content>
              <ul className="flex flex-col gap-2 px-4 pt-1 pb-3">
                {rows.map(({ permission, by }) => (
                  <li key={permission.key} className="flex items-start gap-2 text-sm" data-cy="user-role-permission">
                    {by.length > 0 ? (
                      <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                    ) : (
                      <XIcon className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
                    )}
                    <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
                      <span className="wrap-anywhere">{permissionLabel(permission)}</span>
                      <span className="text-muted wrap-anywhere">
                        {by.length > 0 ? by.join(', ') : t('allows.notGranted')}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Disclosure.Content>
          </Disclosure>
        );
      })}
    </section>
  );
}
