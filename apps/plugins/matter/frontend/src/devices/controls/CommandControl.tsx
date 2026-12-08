import { Button, ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import {
  COLOR_INPUT,
  hasInputs,
  type CapabilityValueState,
  type CommandAvailability,
  type CommandConfirmation,
  type CommandDefinition,
} from '../../../../shared/profiles';
import { useMatterTranslations } from '../../i18n';
import type { CommandRunner } from '../useCommandRunner';
import { ArgumentInput } from './ArgumentInput';
import { ColorInput } from './ColorInput';
import { argumentFields, initialValue, isValid, wireArguments, type InputValue } from './argumentFields';

/** Confirmations asked in a dialog on every press: opening a door is never one click. */
const ASKED: ReadonlySet<CommandConfirmation> = new Set(['unlock', 'unbolt']);
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * One command of a profile, drawn from the manifest: its arguments by control kind and a send button, which asks first
 * for a command with an `unlock` or `unbolt` confirmation. A command the device lacks the feature for shows why instead.
 */
export function CommandControl({
  command,
  availability,
  values,
  unlocked,
  runner,
}: Readonly<{
  command: CommandDefinition;
  availability: CommandAvailability;
  values: readonly CapabilityValueState[];
  unlocked: boolean;
  runner: CommandRunner;
}>) {
  const { t } = useMatterTranslations();
  const fields = argumentFields(command, availability);
  const [entered, setEntered] = useState<Record<string, InputValue>>(() => ({
    ...(command.control === 'color' ? { [COLOR_INPUT]: '#ffffff' } : {}),
    ...Object.fromEntries(fields.map((field) => [field.argument.name, initialValue(field, values)])),
  }));

  if (!availability.available && availability.reason === 'feature_missing' && command.unsupportedLabelKey) {
    return (
      <p className="mt:text-sm mt:text-muted" data-cy="matter-command-unsupported" data-command={command.id}>
        {t(command.unsupportedLabelKey)}
      </p>
    );
  }

  const set = (name: string) => (value: InputValue) => setEntered((current) => ({ ...current, [name]: value }));
  const colorValid = command.control !== 'color' || HEX_COLOR.test(String(entered[COLOR_INPUT] ?? ''));
  const valid = colorValid && fields.every((field) => isValid(field, entered[field.argument.name]));
  // The pressed button is pending, not disabled: a disabled button would drop the keyboard focus.
  const isPending = runner.sending === command.id;
  const inputsDisabled = !unlocked || !availability.available;
  const isDisabled = inputsDisabled || !valid || (runner.sending !== null && !isPending);
  const send = () => runner.send(command.id, hasInputs(command) ? wireArguments(command, fields, entered) : undefined);
  const label = t(command.labelKey);
  const dataCy = `matter-command-${command.id}`;

  return (
    <div className="mt:flex mt:flex-wrap mt:items-end mt:gap-2">
      {command.control === 'color' && (
        <ColorInput value={String(entered[COLOR_INPUT])} isDisabled={inputsDisabled} onChange={set(COLOR_INPUT)} />
      )}
      {fields.map((field) => (
        <ArgumentInput
          key={field.argument.name}
          field={field}
          value={entered[field.argument.name]}
          isDisabled={inputsDisabled}
          onChange={set(field.argument.name)}
          dataCy={`matter-command-${field.argument.name}`}
        />
      ))}
      {command.confirmation && ASKED.has(command.confirmation) ? (
        <ConfirmableButton
          label={label}
          status="warning"
          isDisabled={isDisabled}
          isPending={isPending}
          onConfirm={send}
          confirm={{
            title: t(`devices.commands.confirm.${command.confirmation}.title`),
            message: t(`devices.commands.confirm.${command.confirmation}.message`),
            confirmLabel: label,
            'data-cy': `matter-confirm-${command.id}`,
          }}
          buttonProps={{ size: 'sm' }}
          data-cy={dataCy}
        />
      ) : (
        <Button
          size="sm"
          variant="secondary"
          isDisabled={isDisabled}
          isPending={isPending}
          onPress={() => void send()}
          data-cy={dataCy}
        >
          {label}
        </Button>
      )}
    </div>
  );
}
