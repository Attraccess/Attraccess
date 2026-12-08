import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import type { ProfileWarning } from '../../../shared/profiles';
import { useMatterTranslations } from '../i18n';
import type { CapabilityState } from './api';
import { CapabilityValueRow } from './CapabilityValueRow';
import { ProfileControls } from './controls/ProfileControls';
import type { TestControlsAccess } from './EndpointTreeProps';

const SUPPORT_COLOR = { supported: 'success', partial: 'warning', unsupported: 'danger' } as const;
/** The warning hint of the manifest, as the flow node shows it too: physical security warns, non-safety informs. */
const WARNING_STATUS: Record<ProfileWarning, 'warning' | 'default'> = {
  physicalSecurity: 'warning',
  nonSafety: 'default',
};
const WARNING_HOOK: Record<ProfileWarning, string> = {
  physicalSecurity: 'matter-physical-security',
  nonSafety: 'matter-capability-not-safety',
};

/**
 * One matched capability (standard profile): its label and variant, support and tested chips, the warning its manifest
 * names (a lock is physical security; a switch is not a safety function), shown to everyone who sees it, and its
 * values. With `testControls` (the user may send direct commands) a capability with commands gets its controls, drawn
 * from the manifest.
 */
export function CapabilityItem({
  capability,
  nodeId,
  endpointId,
  testControls,
}: Readonly<{
  capability: CapabilityState;
  nodeId: string;
  endpointId: number;
  testControls: TestControlsAccess | null;
}>) {
  const { t } = useMatterTranslations();
  return (
    <li className="mt:flex mt:flex-col mt:gap-1" data-cy="matter-capability" data-profile={capability.key}>
      <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
        <span className="mt:font-semibold" data-cy="matter-capability-label">
          {t(capability.labelKey)}
          {capability.variantLabelKey && ` · ${t(capability.variantLabelKey)}`}
        </span>
        <Chip size="sm" variant="soft" color={SUPPORT_COLOR[capability.support]} data-cy="matter-capability-support">
          {t(`devices.capabilities.support.${capability.support}`)}
        </Chip>
        <Chip size="sm" variant="soft" data-cy="matter-capability-tested">
          {t(`devices.capabilities.tested.${capability.tested}`)}
        </Chip>
      </div>
      {capability.warning && (
        <StatusAlert
          status={WARNING_STATUS[capability.warning]}
          title={t(`profiles.warnings.${capability.warning}.title`)}
          data-cy={WARNING_HOOK[capability.warning]}
        >
          {t(`profiles.warnings.${capability.warning}.description`)}
        </StatusAlert>
      )}
      <ul className="mt:flex mt:flex-col mt:gap-1">
        {capability.values.map((value) => (
          <CapabilityValueRow key={value.key} profileKey={capability.key} value={value} />
        ))}
      </ul>
      {testControls && capability.commands.length > 0 && (
        <ProfileControls
          nodeId={nodeId}
          endpointId={endpointId}
          capability={capability}
          unlocked={testControls.unlocked}
        />
      )}
    </li>
  );
}
