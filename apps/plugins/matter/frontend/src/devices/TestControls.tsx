import { Button } from '@attraccess/plugins-frontend-ui';
import { Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useMatterTranslations } from '../i18n';
import type { CapabilityState } from './api';
import { CommandOutcome } from './CommandOutcome';
import { useCommandRunner } from './useCommandRunner';

const LEVEL_COMMAND = 'moveToLevelWithOnOff';
const MAX_LEVEL = 254;

/**
 * The test controls of one capability: a button per command, and for a dimmer a level with "Set level". Locked until
 * the page's controls are unlocked; a command the device cannot take now is disabled with the reason. Sends without
 * further dialogs: the unlock was the confirmation.
 */
export function TestControls({
  nodeId,
  endpointId,
  capability,
  unlocked,
}: Readonly<{ nodeId: string; endpointId: number; capability: CapabilityState; unlocked: boolean }>) {
  const { t } = useMatterTranslations();
  // Changes only when one of this capability's values does: then a late report may have arrived.
  const valuesVersion = JSON.stringify(capability.values.map((value) => [value.key, value.observedAt, value.value]));
  const runner = useCommandRunner(nodeId, endpointId, capability.key, valuesVersion);
  const [level, setLevel] = useState('');
  const levelValue = Number(level);
  const levelValid = level.trim() !== '' && Number.isInteger(levelValue) && levelValue >= 0 && levelValue <= MAX_LEVEL;
  const reasons = new Set(capability.commands.flatMap((command) => command.reason ?? []));
  return (
    <div className="mt:flex mt:flex-col mt:gap-2" data-cy="matter-test-controls" data-profile={capability.key}>
      <p className="mt:text-sm mt:text-muted" data-cy="matter-test-controls-not-safety">
        {t('devices.commands.notSafety')}
      </p>
      <div className="mt:flex mt:flex-wrap mt:items-end mt:gap-2">
        {capability.commands.map((command) => {
          // The pressed button is pending, not disabled: a disabled button would drop the keyboard focus.
          const isPending = runner.sending === command.id;
          const isDisabled = !unlocked || !command.available || (runner.sending !== null && !isPending);
          if (command.id !== LEVEL_COMMAND) {
            return (
              <Button
                key={command.id}
                size="sm"
                variant="secondary"
                isDisabled={isDisabled}
                isPending={isPending}
                onPress={() => void runner.send(command.id)}
                data-cy={`matter-command-${command.id}`}
              >
                {t(command.labelKey)}
              </Button>
            );
          }
          return (
            <div key={command.id} className="mt:flex mt:flex-wrap mt:items-end mt:gap-2">
              {/* Not a NumberField: it commits on blur, so the first press on the button would be lost. */}
              <TextField
                type="number"
                value={level}
                onChange={setLevel}
                isDisabled={!unlocked || !command.available}
                data-cy="matter-command-level"
              >
                <Label>{t('devices.commands.level', { max: MAX_LEVEL })}</Label>
                <Input min={0} max={MAX_LEVEL} step={1} inputMode="numeric" />
              </TextField>
              <Button
                size="sm"
                variant="secondary"
                isDisabled={isDisabled || !levelValid}
                isPending={isPending}
                onPress={() => void runner.send(command.id, { level: levelValue })}
                data-cy={`matter-command-${command.id}`}
              >
                {t(command.labelKey)}
              </Button>
            </div>
          );
        })}
      </div>
      {[...reasons].map((reason) => (
        <p key={reason} className="mt:text-sm mt:text-muted" data-cy="matter-command-unavailable">
          {t(`devices.commands.unavailable.${reason}`)}
        </p>
      ))}
      <CommandOutcome runner={runner} commands={capability.commands} />
    </div>
  );
}
