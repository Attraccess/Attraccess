// What a printer may do: its machine, what members may do and what happens without a session.
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { updatePrinterSettings, type AdminPrinter, type NoSessionAction, type PrinterSettingsPatch } from '../api';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { errorText } from '../shared/errorText';
import { MachineChoice } from './MachineChoice';
import { SessionEndHint } from './SessionEndHint';

const SWITCHES = ['membersControl', 'membersUpload', 'membersCamera', 'blockOnError', 'blockOnOffline'] as const;
/** The settings that need a sentence more than their label. */
const HELP: Partial<Record<(typeof SWITCHES)[number], string>> = {
  membersControl: 'settings.membersControlHelp',
  blockOnOffline: 'settings.blockOnOfflineHelp',
};

/** Every control saves at once. `withMachine` is off where the machine is already given (machine settings). */
export function PrinterSettingsForm({ printer, withMachine = true }: { printer: AdminPrinter; withMachine?: boolean }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const helpId = useId();
  const [error, setError] = useState<string | null>(null);
  /** What is being saved, shown already; one change at a time. */
  const [saving, setSaving] = useState<PrinterSettingsPatch | null>(null);
  const shown = { ...printer, ...saving };

  const save = async (patch: PrinterSettingsPatch) => {
    if (saving) return;
    setSaving(patch);
    setError(null);
    try {
      const saved = await updatePrinterSettings(printer.id, patch);
      client.setQueryData(['printers', 'admin', printer.id], saved);
      void client.invalidateQueries({ queryKey: ['printers'] });
    } catch (failure) {
      setError(errorText(failure, language));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      {withMachine && (
        <MachineChoice
          resourceId={shown.resourceId}
          onChange={(resourceId) => void save({ resourceId })}
          isDisabled={saving !== null}
        />
      )}
      {SWITCHES.map((key) => (
        <div key={key} className="pr:flex pr:flex-col pr:gap-1">
          <LabeledSwitch
            isSelected={shown[key]}
            // Not disabled, which would take the focus from the switch just pressed.
            isReadOnly={saving !== null}
            onChange={(selected) => void save({ [key]: selected })}
            aria-describedby={HELP[key] && `${helpId}-${key}`}
            data-cy={`printers-setting-${key}`}
          >
            <span>{t(`settings.${key}`)}</span>
            {saving && key in saving && <Spinner size="sm" aria-label={t('common.saving')} />}
          </LabeledSwitch>
          {HELP[key] && (
            <p id={`${helpId}-${key}`} className="pr:text-sm pr:text-muted">
              {t(HELP[key])}
            </p>
          )}
        </div>
      ))}
      <ChoiceSelect
        label={t('settings.noSessionAction')}
        description={t('settings.noSessionHelp')}
        value={shown.noSessionAction}
        options={(['none', 'notify', 'pause'] as const).map((value) => ({ value, label: t(`noSession.${value}`) }))}
        onChange={(value) => void save({ noSessionAction: value as NoSessionAction })}
        isDisabled={saving !== null}
        dataCy="printers-no-session"
      />
      {error && <StatusAlert role="alert" status="danger" title={error} />}
      {printer.resourceId !== null && <SessionEndHint />}
    </div>
  );
}
