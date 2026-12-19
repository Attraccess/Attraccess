import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { RoleWithUsageDto, SsoProvider, UserRole } from '@attraccess/react-query-client';
import { useRbacCatalogTranslations } from '../../../../../hooks/useRbacCatalogTranslations';
import { RoleSourceChip } from './RoleSourceChip';
import { SsoAssignmentBadges } from './SsoAssignmentBadges';

interface RoleRowProps {
  role: RoleWithUsageDto;
  isSelected: boolean;
  isDisabled: boolean;
  /** Why the row is locked, shown under the switch. */
  lockedReason?: string;
  ssoAssignments: UserRole[];
  providersById?: Map<number, SsoProvider>;
  onChange: (checked: boolean) => void;
}

export function RoleRow({
  role,
  isSelected,
  isDisabled,
  lockedReason,
  ssoAssignments,
  providersById,
  onChange,
}: RoleRowProps) {
  const { roleName } = useRbacCatalogTranslations();
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <LabeledSwitch
          isSelected={isSelected}
          onChange={onChange}
          isDisabled={isDisabled}
          data-cy={`user-permission-form-${role.key}-checkbox`}
        >
          {roleName(role)}
        </LabeledSwitch>
        <RoleSourceChip roleKey={role.key} isSystemManaged={role.isSystemManaged} />
      </div>
      {lockedReason ? (
        <p className="text-xs text-muted mt-1 ml-1" data-cy={`user-permission-form-${role.key}-reason`}>
          {lockedReason}
        </p>
      ) : null}
      <SsoAssignmentBadges assignments={ssoAssignments} providersById={providersById} />
    </div>
  );
}
