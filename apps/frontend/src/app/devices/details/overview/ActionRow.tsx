import type { DeviceActionDto, DeviceActionRunDto } from '@attraccess/react-query-client';
import { Button, StatusDialog, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { PlayIcon } from 'lucide-react';
import { useState } from 'react';
import { ActionOutcome } from './ActionOutcome';
import { ArgumentField, type ArgumentValue } from './ArgumentField';
import { useOverviewTranslations } from './useOverviewTranslations';

interface ActionRowProps {
  action: DeviceActionDto;
  deviceName: string;
  isRunning: boolean;
  isBusy: boolean;
  result: DeviceActionRunDto | undefined;
  onRun: (args: Record<string, unknown>, confirmed: boolean) => unknown;
}

const initialValues = (action: DeviceActionDto): Record<string, ArgumentValue | undefined> =>
  Object.fromEntries((action.arguments ?? []).map((argument) => [argument.key, argument.default]));

/** One action with inputs for its arguments and a Run button. A guarded action asks first. */
export function ActionRow({ action, deviceName, isRunning, isBusy, result, onRun }: Readonly<ActionRowProps>) {
  const { t } = useOverviewTranslations();
  const language = useTranslationState((state) => state.language);
  const [values, setValues] = useState(() => initialValues(action));
  const [isAsking, setIsAsking] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const name = action.name[language];
  const missing = (action.arguments ?? []).filter(
    ({ key, required, type }) => required && values[key] === undefined && type !== 'boolean',
  );
  const given = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));

  const press = () => {
    setShowMissing(true);
    if (missing.length > 0) return;
    if (action.guard) setIsAsking(true);
    else void onRun(given, false);
  };

  return (
    <li className="flex flex-col gap-3 py-3" data-cy={`device-action-${action.key}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium wrap-anywhere">{name}</span>
        <Button
          size="sm"
          variant="secondary"
          isPending={isRunning}
          isDisabled={isBusy && !isRunning}
          onPress={press}
          data-cy={`device-action-run-${action.key}`}
        >
          <PlayIcon className="size-3.5" />
          {t('actions.run')}
        </Button>
      </div>
      {(action.arguments ?? []).length > 0 && (
        <div className="grid items-start gap-3 sm:grid-cols-2">
          {(action.arguments ?? []).map((argument) => (
            <ArgumentField
              key={argument.key}
              argument={argument}
              value={values[argument.key]}
              isInvalid={showMissing && missing.includes(argument)}
              onChange={(value) => setValues((before) => ({ ...before, [argument.key]: value }))}
            />
          ))}
        </div>
      )}
      {result && <ActionOutcome actionName={name} result={result} />}
      {action.guard && (
        <StatusDialog
          isOpen={isAsking}
          onClose={() => setIsAsking(false)}
          status="warning"
          title={t('actions.guard.title', { action: name, device: deviceName })}
          closeLabel={t('actions.guard.cancel')}
          action={{
            label: t('actions.guard.confirm', { action: name }),
            onPress: async () => {
              setIsAsking(false);
              await onRun(given, true);
            },
            'data-cy': 'device-action-guard-confirm',
          }}
          data-cy="device-action-guard"
        >
          {action.guard.text[language]}
        </StatusDialog>
      )}
    </li>
  );
}
