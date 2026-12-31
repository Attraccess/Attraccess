import { FieldError, Input, TextField } from '@heroui/react';
import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ServerSettingsDto, UpdateServerSettingsDto } from '@attraccess/react-query-client';
import { SettingsNumberRow } from '../../components/SettingsNumberRow';
import { SettingsRow } from '../../components/SettingsRow';
import { BYTES_PER_MB, fromShownUnit, SERVER_SETTING_LIMITS, toShownUnit } from '../../serverSettings';
import type { ServerField } from './serverFieldProblems';
import en from './en.json';
import de from './de.json';

interface ServerFieldsProps {
  saved: ServerSettingsDto;
  /** The edits made so far; a missing key shows the saved value. */
  draft: UpdateServerSettingsDto;
  /** The fields to mark as invalid. */
  problems: ServerField[];
  isDisabled: boolean;
  onChange: (change: UpdateServerSettingsDto) => void;
}

/** The address of the web interface, the image limits and whether billing is hidden, part of the form of Settings → General. */
export function ServerFields({ saved, draft, problems, isDisabled, onChange }: Readonly<ServerFieldsProps>) {
  const { t } = useTranslations({ en, de });
  const frontendUrl = draft.frontendUrl === undefined ? saved.frontendUrl : draft.frontendUrl;
  const error = (field: ServerField) => (problems.includes(field) ? t(`inputs.${field}.errors.invalid`) : null);
  return (
    <>
      <SettingsRow
        stacked
        hintId="frontend-url-hint"
        label={t('inputs.frontendUrl.label')}
        hint={t('inputs.frontendUrl.description')}
      >
        <TextField
          isDisabled={isDisabled}
          className="w-full"
          aria-label={t('inputs.frontendUrl.label')}
          aria-describedby="frontend-url-hint"
          value={frontendUrl ?? ''}
          isInvalid={problems.includes('frontendUrl')}
          onChange={(next) => onChange({ frontendUrl: next })}
        >
          <Input type="url" />
          <FieldError>{error('frontendUrl')}</FieldError>
        </TextField>
      </SettingsRow>
      <SettingsNumberRow
        label={t('inputs.maxFileSizeBytes.label')}
        hint={t('inputs.maxFileSizeBytes.description')}
        value={toShownUnit(draft.maxFileSizeBytes ?? saved.maxFileSizeBytes, BYTES_PER_MB)}
        maxValue={SERVER_SETTING_LIMITS.maxFileSizeBytes.max / BYTES_PER_MB}
        error={error('maxFileSizeBytes')}
        isDisabled={isDisabled}
        onChange={(next) => onChange({ maxFileSizeBytes: fromShownUnit(next, BYTES_PER_MB, saved.maxFileSizeBytes) })}
      />
      <SettingsNumberRow
        label={t('inputs.imageCacheMaxAgeDays.label')}
        hint={t('inputs.imageCacheMaxAgeDays.description')}
        value={draft.imageCacheMaxAgeDays ?? saved.imageCacheMaxAgeDays}
        maxValue={SERVER_SETTING_LIMITS.imageCacheMaxAgeDays.max}
        error={error('imageCacheMaxAgeDays')}
        isDisabled={isDisabled}
        onChange={(next) => onChange({ imageCacheMaxAgeDays: next })}
      />
      <SettingsRow stacked label={t('inputs.hideBilling.label')} hint={t('inputs.hideBilling.description')}>
        <LabeledSwitch
          isSelected={draft.hideBilling ?? saved.hideBilling}
          isDisabled={isDisabled}
          onChange={(next) => onChange({ hideBilling: next })}
          data-cy="hide-billing-switch"
        >
          {t('inputs.hideBilling.switch')}
        </LabeledSwitch>
      </SettingsRow>
    </>
  );
}
