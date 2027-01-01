import { useId } from 'react';
import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { RoleWithUsageDto, SsoProvider, UserRole } from '@attraccess/react-query-client';
import { useRbacCatalogTranslations } from '../../../../../hooks/useRbacCatalogTranslations';
import { RoleSourceChip } from './RoleSourceChip';
import { SsoAssignmentBadges } from './SsoAssignmentBadges';

interface RoleRowProps {
  role: RoleWithUsageDto;
  isSelected: boolean;
  isDisabled: boolean;
  /** Why the row is locked, shown under the name. */
  lockedReason?: string;
  ssoAssignments: UserRole[];
  providersById?: Map<number, SsoProvider>;
  /** Omitted for read-only rows. */
  onChange?: (checked: boolean) => void;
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
  const { roleName, roleDescription } = useRbacCatalogTranslations();
  const reasonId = useId();
  const description = lockedReason ?? roleDescription(role);
  return (
    <div className="flex flex-col border-b border-separator py-3">
      <div className="flex items-center gap-2">
        <LabeledSwitch
          isSelected={isSelected}
          onChange={onChange}
          isDisabled={isDisabled}
          aria-describedby={description ? reasonId : undefined}
          data-cy={`user-permission-form-${role.key}-checkbox`}
          className="min-w-0"
        >
          <span className="font-medium wrap-anywhere">{roleName(role)}</span>
        </LabeledSwitch>
        <RoleSourceChip roleKey={role.key} isSystemManaged={role.isSystemManaged} />
      </div>
      {description ? (
        <p
          id={reasonId}
          className="mt-1 pl-13 text-sm text-muted wrap-anywhere"
          data-cy={`user-permission-form-${role.key}-reason`}
        >
          {description}
        </p>
      ) : null}
      <SsoAssignmentBadges assignments={ssoAssignments} providersById={providersById} />
    </div>
  );
}
