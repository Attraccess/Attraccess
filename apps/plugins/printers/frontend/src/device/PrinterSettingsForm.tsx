// What a printer may do: its machine, what members may do and what happens without a session.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  fetchResources,
  updatePrinterSettings,
  type AdminPrinter,
  type NoSessionAction,
  type PrinterSettingsPatch,
} from '../api';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { errorText } from '../shared/errorText';

const SWITCHES = ['membersControl', 'membersUpload', 'membersCamera', 'blockOnError', 'blockOnOffline'] as const;
const NONE = 'none';

/** Every control saves at once. `withMachine` is off where the machine is already given (machine settings). */
export function PrinterSettingsForm({ printer, withMachine = true }: { printer: AdminPrinter; withMachine?: boolean }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const resources = useQuery({
    queryKey: ['printers', 'resources'],
    queryFn: () => fetchResources(''),
    enabled: withMachine,
  });

  const save = async (patch: PrinterSettingsPatch) => {
    setError(null);
    try {
      const saved = await updatePrinterSettings(printer.id, patch);
      client.setQueryData(['printers', 'admin', printer.id], saved);
      void client.invalidateQueries({ queryKey: ['printers'] });
    } catch (failure) {
      setError(errorText(failure, language));
    }
  };

  const machines = resources.data?.data ?? [];
  // The assigned machine stays selectable even when it is not among the first ones listed.
  const assigned =
    printer.resourceId !== null && !machines.some((machine) => machine.id === printer.resourceId)
      ? [{ id: printer.resourceId, name: `#${printer.resourceId}` }]
      : [];

  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      {withMachine && (
        <ChoiceSelect
          label={t('settings.machine')}
          description={t('settings.machineHelp')}
          value={printer.resourceId === null ? NONE : String(printer.resourceId)}
          options={[
            { value: NONE, label: t('settings.noMachine') },
            ...[...assigned, ...machines].map((machine) => ({ value: String(machine.id), label: machine.name })),
          ]}
          onChange={(value) => void save({ resourceId: value === NONE ? null : Number(value) })}
          dataCy="printers-machine"
        />
      )}
      {SWITCHES.map((key) => (
        <LabeledSwitch
          key={key}
          isSelected={printer[key]}
          onChange={(selected) => void save({ [key]: selected })}
          data-cy={`printers-setting-${key}`}
        >
          <span>{t(`settings.${key}`)}</span>
        </LabeledSwitch>
      ))}
      <ChoiceSelect
        label={t('settings.noSessionAction')}
        description={t('settings.noSessionHelp')}
        value={printer.noSessionAction}
        options={(['none', 'notify', 'pause'] as const).map((value) => ({ value, label: t(`noSession.${value}`) }))}
        onChange={(value) => void save({ noSessionAction: value as NoSessionAction })}
        dataCy="printers-no-session"
      />
      {error && <StatusAlert status="danger" title={error} />}
    </div>
  );
}
