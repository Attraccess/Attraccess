import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Checkbox, CheckboxGroup, Description, FieldError, Label, Radio, RadioGroup, Spinner } from '@heroui/react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  CardWriterSettingsDto,
  useGetCardWriterSettings,
  UseGetCardWriterSettingsKeyFn,
  useGetReaders,
  useUpdateCardWriterSettings,
} from '@attraccess/react-query-client';
import { SettingsSection } from '../../components/SettingsSection';
import { SettingsRow } from '../../components/SettingsRow';
import { SettingsSaveBar } from '../../components/SettingsSaveBar';
import { UidOnlyCardsSetting } from './UidOnlyCardsSetting';
import { ModuleNotLicensedPage } from '../../../../components/licenseRefusal/ModuleNotLicensedPage';
import { getLicenseRefusal } from '../../../../utils/apiError';
import { useToastMessage } from '../../../../components/toastProvider';
import { cardWritingBlocker, pairedReadersOnly } from '../../../attractap/cardWriting';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

type Mode = CardWriterSettingsDto['mode'];

/**
 * RFID card enrollment: which Attractap readers may enroll and reset RFID cards. Card keys are written
 * through these readers, so an operator can limit the work to readers in a trusted place. Mount it only when the
 * license includes `attractap`.
 */
export function CardWriterSettings() {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { data: settings, isLoading, error, refetch } = useGetCardWriterSettings();
  const { data: allReaders, isLoading: readersLoading } = useGetReaders();
  const readers = allReaders ? pairedReadersOnly(allReaders) : undefined;

  // A key absent from the draft means "untouched": the field then shows the server's value, so a
  // background refetch can never overwrite what the operator is typing.
  const [draft, setDraft] = useState<Partial<CardWriterSettingsDto>>({});
  const mode: Mode = draft.mode ?? settings?.mode ?? 'all';
  // A deleted reader stays in the stored list; it must neither count as picked nor make the form dirty.
  const existingOnly = (ids: number[]) =>
    readers ? ids.filter((id) => readers.some((reader) => reader.id === id)) : ids;
  const savedReaderIds = existingOnly(settings?.readerIds ?? []);
  const readerIds = draft.readerIds ?? savedReaderIds;

  const { mutate: save, isPending: isSaving } = useUpdateCardWriterSettings(undefined, {
    onSuccess(data) {
      toast.success({ title: t('success.title'), description: t('success.description') });
      queryClient.setQueryData(UseGetCardWriterSettingsKeyFn(), data);
      setDraft({});
    },
    onError(error: Error) {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    },
  });

  const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));
  const isDirty = mode !== (settings?.mode ?? 'all') || (mode === 'selected' && !sameIds(readerIds, savedReaderIds));
  // "Selected readers" with nothing selected would silently switch card enrollment off everywhere.
  const isSaveDisabled = mode === 'selected' && readerIds.length === 0;

  // Without settings the form is not shown: a field reading the failed query would ask again on mount, which puts the
  // query back to loading, unmounts the field, fails again, and so on (ATT-1534).
  if (!settings && error) {
    const refusal = getLicenseRefusal(error);
    return (
      <SettingsSection title={t('title')} description={t('description')}>
        {refusal ? (
          <ModuleNotLicensedPage refusal={refusal} data-cy="attractap-settings-not-licensed" />
        ) : (
          <>
            <StatusAlert status="danger" data-cy="card-writer-settings-load-error">
              {t('loadFailed')}
            </StatusAlert>
            <div>
              <Button variant="secondary" onPress={() => void refetch()} data-cy="card-writer-settings-retry">
                {t('retry')}
              </Button>
            </div>
          </>
        )}
      </SettingsSection>
    );
  }

  if (isLoading || !settings) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
        {t('loading')}
      </div>
    );
  }

  return (
    <SettingsSection title={t('title')} description={t('description')}>
      <SettingsRow label={t('mode.label')} hint={t('mode.description')} stacked>
        <RadioGroup
          value={mode}
          onChange={(value) => setDraft((current) => ({ ...current, mode: value as Mode }))}
          data-testid="card-writer-mode"
        >
          <Label className="sr-only">{t('mode.label')}</Label>
          {(['all', 'selected', 'secured'] as const).map((option) => (
            <Radio key={option} value={option} data-testid={`card-writer-mode-${option}`}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(`mode.options.${option}.label`)}</Label>
              </Radio.Content>
              <Description>{t(`mode.options.${option}.description`)}</Description>
            </Radio>
          ))}
        </RadioGroup>
      </SettingsRow>

      {mode === 'selected' && (
        <SettingsRow label={t('readers.label')} hint={t('readers.description')} stacked>
          {readersLoading ? (
            <Spinner size="sm" aria-label={t('readers.loading')} data-testid="card-writer-readers-loading" />
          ) : readers?.length ? (
            <CheckboxGroup
              value={readerIds.map(String)}
              onChange={(values) => setDraft((current) => ({ ...current, readerIds: values.map(Number) }))}
              aria-label={t('readers.label')}
              isInvalid={isSaveDisabled}
              data-testid="card-writer-readers"
            >
              {readers.map((reader) => {
                const blocker = cardWritingBlocker(reader);
                return (
                  <Checkbox key={reader.id} value={String(reader.id)}>
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <Label>{reader.name}</Label>
                    </Checkbox.Content>
                    {blocker ? (
                      <Description data-testid={`card-writer-reader-${reader.id}-blocker`}>
                        {t(`readers.blockers.${blocker}`)}
                      </Description>
                    ) : null}
                  </Checkbox>
                );
              })}
              <FieldError>{t('readers.required')}</FieldError>
            </CheckboxGroup>
          ) : (
            <Description>{t('readers.none')}</Description>
          )}
        </SettingsRow>
      )}

      <SettingsSaveBar
        isDirty={isDirty}
        isSaving={isSaving}
        isSaveDisabled={isSaveDisabled}
        onSave={() => save({ body: { mode, readerIds: mode === 'selected' ? readerIds : savedReaderIds } })}
        onDiscard={() => setDraft({})}
      />

      {/* Below the save bar: it saves on its own. */}
      <UidOnlyCardsSetting settings={settings} />
    </SettingsSection>
  );
}
