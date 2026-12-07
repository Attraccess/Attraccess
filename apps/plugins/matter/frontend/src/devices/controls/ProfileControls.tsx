import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { controlLayout, isProfileKey, profileDefinition } from '../../../../shared/profiles';
import { useMatterTranslations } from '../../i18n';
import type { CapabilityState } from '../api';
import { CommandOutcome } from '../CommandOutcome';
import { useCommandRunner } from '../useCommandRunner';
import { CommandControl } from './CommandControl';

/**
 * The direct controls of one capability, laid out from the profile manifest in its control groups; nothing here knows
 * a device type. Locked until the page's controls are unlocked; a command the device cannot take now is disabled with
 * the reason. The profile's warning stands above the controls: a lock is physical security, everything else is not a
 * safety function.
 */
export function ProfileControls({
  nodeId,
  endpointId,
  capability,
  unlocked,
}: Readonly<{ nodeId: string; endpointId: number; capability: CapabilityState; unlocked: boolean }>) {
  const { t } = useMatterTranslations();
  // Changes only when one of this capability's values does: then a late report may have arrived.
  const valuesVersion = JSON.stringify(capability.values.map((value) => [value.key, value.observedAt, value.value]));
  const runner = useCommandRunner(nodeId, endpointId, capability.key, valuesVersion);
  if (!isProfileKey(capability.key)) return null;
  const availability = new Map(capability.commands.map((command) => [command.id, command]));
  const profile = profileDefinition(capability.key);
  // A command the device lacks the feature for and that has its own text says so in place of its button.
  const ownText = new Set(profile.commands.flatMap((command) => (command.unsupportedLabelKey ? [command.id] : [])));
  const reasons = new Set(
    capability.commands.flatMap((command) =>
      command.reason === 'feature_missing' && ownText.has(command.id) ? [] : (command.reason ?? []),
    ),
  );
  return (
    <div className="mt:flex mt:flex-col mt:gap-2" data-cy="matter-test-controls" data-profile={capability.key}>
      {capability.warning === 'physicalSecurity' ? (
        <StatusAlert
          status="warning"
          title={t('profiles.warnings.physicalSecurity.title')}
          data-cy="matter-physical-security"
        >
          {t('devices.commands.physicalSecurity')}
        </StatusAlert>
      ) : (
        <p className="mt:text-sm mt:text-muted" data-cy="matter-test-controls-not-safety">
          {t('devices.commands.notSafety')}
        </p>
      )}
      {controlLayout(profile, new Set(availability.keys())).map((group, _index, groups) => (
        <div
          key={group.key}
          className="mt:flex mt:flex-col mt:gap-1"
          data-cy="matter-control-group"
          data-group={group.key}
        >
          {group.labelKey && groups.length > 1 && (
            <span className="mt:text-sm mt:font-medium">{t(group.labelKey)}</span>
          )}
          <div className="mt:flex mt:flex-wrap mt:items-end mt:gap-2">
            {group.commands.map((command) => {
              const now = availability.get(command.id);
              return (
                now && (
                  <CommandControl
                    key={command.id}
                    command={command}
                    availability={now}
                    values={capability.values}
                    unlocked={unlocked}
                    runner={runner}
                  />
                )
              );
            })}
          </div>
        </div>
      ))}
      {[...reasons].map((reason) => (
        <p key={reason} className="mt:text-sm mt:text-muted" data-cy="matter-command-unavailable">
          {t(`devices.commands.unavailable.${reason}`)}
        </p>
      ))}
      <CommandOutcome runner={runner} commands={capability.commands} />
    </div>
  );
}
