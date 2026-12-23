import { Chip } from '@heroui/react';
import { PencilIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  DataTable,
  DataTableColumn,
  TableRowActions,
  useTranslations,
  type DataTableQueryState,
} from '@attraccess/plugins-frontend-ui';
import { PasswordPolicyDto, PasswordPolicyOverrideDto, PasswordPolicyRole } from '@attraccess/react-query-client';
import { SettingsRow } from '../../../components/SettingsRow';
import { POLICY_FIELD_KEYS } from '../policy-fields';
import { RoleOverridesModal } from '../RoleOverridesModal';
import en from '../en.json';
import de from '../de.json';

const OVERRIDE_ROLES: PasswordPolicyRole[] = [PasswordPolicyRole.ADMIN];

interface OverrideRow {
  role: PasswordPolicyRole;
  /** How many policy fields the role overrides. */
  count: number;
}

interface PasswordPolicyOverridesProps extends DataTableQueryState {
  /** The stored global policy; the section loads it. */
  policy: PasswordPolicyDto;
  /** The stored per-role overrides; the section loads them. `undefined` while loading or after a failed load; outdated while `error` is set. */
  overrides: PasswordPolicyOverrideDto[] | undefined;
}

export function PasswordPolicyOverrides({ policy, overrides, isLoading, error }: PasswordPolicyOverridesProps) {
  const { t } = useTranslations({ en, de });
  const [editingRole, setEditingRole] = useState<PasswordPolicyRole | null>(null);
  const overridesByRole = useMemo(() => new Map((overrides ?? []).map((row) => [row.role, row])), [overrides]);

  // No role rows on unknown data: they would read as "inherits" and open the editor without the stored override.
  const rows: OverrideRow[] = (overrides && !error ? OVERRIDE_ROLES : []).map((role) => {
    const row = overridesByRole.get(role);
    const count = row ? POLICY_FIELD_KEYS.filter((key) => row[key as keyof typeof row] !== null).length : 0;
    return { role, count };
  });
  const columns: DataTableColumn<OverrideRow>[] = [
    { id: 'role', header: t('overrides.role'), isRowHeader: true, cell: ({ role }) => t(`overrides.roles.${role}`) },
    {
      id: 'status',
      header: t('overrides.status'),
      cell: ({ count }) =>
        count === 0 ? (
          <Chip variant="soft">{t('overrides.statusInherits')}</Chip>
        ) : (
          <Chip color="warning" variant="soft">
            {t('overrides.statusCustom', { count })}
          </Chip>
        ),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: ({ role }) => (
        <TableRowActions
          itemName={t(`overrides.roles.${role}`)}
          data-cy={`policy-override-actions-${role}`}
          actions={[
            {
              key: 'edit',
              label: t('overrides.edit'),
              icon: PencilIcon,
              onPress: () => setEditingRole(role),
              'data-cy': `policy-override-edit-${role}`,
            },
          ]}
        />
      ),
    },
  ];

  return (
    <>
      <SettingsRow stacked label={t('overrides.title')} hint={t('overrides.subtitle')}>
        {/* One row per overridable role, in role order. */}
        <div className="w-full" data-testid="policy-overrides-table">
          <DataTable<OverrideRow>
            aria-label={t('overrides.title')}
            columns={columns}
            rows={rows}
            isLoading={isLoading}
            error={error}
            getRowId={(row) => row.role}
            rowProps={(row) => ({
              'data-testid': `policy-override-row-${row.role}`,
              onAction: () => setEditingRole(row.role),
            })}
          />
        </div>
      </SettingsRow>

      {/* `policy`, not `{ ...policy, ...policyDraft }`. The modal commits on its own, and inheritance
          resolves server-side against what is *stored* — so seeding an override from an unsaved edit
          would pin it to a value that never existed on the instance (and could then be Discarded),
          while the "inherit: N" hint would name a number no role would actually get. */}
      <RoleOverridesModal
        role={editingRole}
        existing={editingRole ? overridesByRole.get(editingRole) : undefined}
        globalPolicy={policy}
        onClose={() => setEditingRole(null)}
      />
    </>
  );
}
