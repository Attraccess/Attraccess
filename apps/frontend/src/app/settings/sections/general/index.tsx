import { Select } from '../../../../components/select';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FieldError, Form, Input, Spinner, TextField } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  ResourceActivityVisibility,
  ResourceListVisibility,
  useGetResourceVisibilitySettings,
  UseGetResourceVisibilitySettingsKeyFn,
  useGetSystemSettings,
  UseGetSystemSettingsKeyFn,
  UseGetSystemLanguageKeyFn,
  UseGetLicenseInformationKeyFn,
  UseGetLicenseServerStatusKeyFn,
  UseListLicenseKeysKeyFn,
  SystemSettingsDto,
  UpdateServerSettingsDto,
  useUpdateResourceVisibilitySettings,
  useUpdateSystemSettings,
} from '@attraccess/react-query-client';
import { SettingsSection } from '../../components/SettingsSection';
import { SettingsRow } from '../../components/SettingsRow';
import { SettingsSaveBar } from '../../components/SettingsSaveBar';
import { LicenseServerSwitches } from '../../components/LicenseServerSwitches';
import { changedServerSettings } from '../../serverSettings';
import { LicenseKeys } from './LicenseKeys';
import { LicenseServer } from './LicenseServer';
import { ServerFields } from './ServerFields';
import { serverFieldProblems } from './serverFieldProblems';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';
import { isHttpUrl } from '../../../../utils/isHttpUrl';

const ACTIVITY_VISIBILITY_MODES = [ResourceActivityVisibility.ALL, ResourceActivityVisibility.INTRODUCED];
const LIST_VISIBILITY_MODES = [ResourceListVisibility.AUTHENTICATED, ResourceListVisibility.PERMITTED_ONLY];

type Draft = Partial<{
  url: string;
  publicInternetUrl: string;
  defaultLanguage: 'en' | 'de';
  activityVisibility: ResourceActivityVisibility;
  listVisibility: ResourceListVisibility;
}>;

/** Drops the given keys from the draft, so those fields follow the server again. */
const withoutKeys =
  (keys: (keyof Draft)[]) =>
  (current: Draft): Draft =>
    Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key as keyof Draft)));

/** The hint under the machine list select: the load error, the chosen mode's effect, or (while loading) the neutral description. */
const listVisibilityHintKey = (isError: boolean, mode: ResourceListVisibility | undefined): string => {
  if (isError) return 'inputs.listVisibility.loadFailed';
  if (mode === ResourceListVisibility.PERMITTED_ONLY) return 'inputs.listVisibility.permittedOnlyHint';
  if (mode === ResourceListVisibility.AUTHENTICATED) return 'inputs.listVisibility.authenticatedHint';
  return 'inputs.listVisibility.description';
};

/** The hint under the activity select: the load error, the "introduced" effect, or the general description. */
const activityVisibilityHintKey = (isError: boolean, mode: ResourceActivityVisibility | undefined): string => {
  if (isError) return 'inputs.activityVisibility.loadFailed';
  if (mode === ResourceActivityVisibility.INTRODUCED) return 'inputs.activityVisibility.introducedHint';
  return 'inputs.activityVisibility.description';
};

/** The stored application settings, with what the form shows while there are none. */
const savedAppValues = (settings: SystemSettingsDto | undefined) => ({
  savedUrl: settings?.app.url ?? '',
  savedPublicUrl: settings?.app.publicInternetUrl ?? '',
  savedLanguage: settings?.app.defaultLanguage ?? 'de',
});

/** The draft as it is sent: `null` clears the stored address. */
const withTrimmedFrontendUrl = (draft: UpdateServerSettingsDto): UpdateServerSettingsDto =>
  draft.frontendUrl === undefined ? draft : { ...draft, frontendUrl: draft.frontendUrl?.trim() || null };

/** The messages for the two addresses, or `null`: the application URL is required, the public one is not. */
const urlErrors = (t: (key: string) => string, url: string, publicUrl: string) => {
  const required = url ? null : t('inputs.url.errors.required');
  const invalid = isHttpUrl(url) ? null : t('inputs.url.errors.invalid');
  return {
    urlError: required ?? invalid,
    publicUrlError: publicUrl && !isHttpUrl(publicUrl) ? t('inputs.publicInternetUrl.errors.invalid') : null,
  };
};

export function GeneralSection() {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { data: settings, isLoading } = useGetSystemSettings();
  // Stored and saved separately from the system settings. Its loading or failing must not hold up the rest
  // of the page, so only its own select waits for it.
  const {
    data: visibilitySettings,
    isLoading: isVisibilityLoading,
    isError: isVisibilityError,
  } = useGetResourceVisibilitySettings();
  // Derived draft, not a seeded one: a key absent from `draft` means "untouched in this session",
  // and the displayed value falls back to the server's. The alternative — an effect that reassigns
  // the whole draft whenever the query object changes — overwrites edits the operator has not saved
  // yet as soon as a background refetch lands (ATT-868).
  const [draft, setDraft] = useState<Draft>({});
  const [serverDraft, setServerDraft] = useState<UpdateServerSettingsDto>({});
  const [hasAttemptedSave, setHasAttemptedSave] = useState(false);

  // Same query/mutation contract as the old AppSettingsForm — only the presentation changed.
  const { savedUrl, savedPublicUrl, savedLanguage } = savedAppValues(settings);

  const url = draft.url ?? savedUrl;
  const publicInternetUrl = draft.publicInternetUrl ?? savedPublicUrl;
  const defaultLanguage = draft.defaultLanguage ?? savedLanguage;
  const savedActivityVisibility = visibilitySettings?.activityVisibility;
  const activityVisibility = draft.activityVisibility ?? savedActivityVisibility;
  const savedListVisibility = visibilitySettings?.listVisibility;
  const listVisibility = draft.listVisibility ?? savedListVisibility;

  const { mutateAsync: saveSettings, isPending: isSavingSettings } = useUpdateSystemSettings(undefined, {
    onSuccess(data) {
      // Prime the cache from the response and release the pin in the same tick. Invalidating and
      // then clearing the draft would flash the pre-save value for a frame while the refetch is in
      // flight, and holding the pin past the commit would make the fields ignore the server for the
      // lifetime of the mount — a later change by another operator would then surface as a phantom
      // "unsaved changes" bar whose Save reverts them.
      queryClient.setQueryData(UseGetSystemSettingsKeyFn(), data);
      queryClient.invalidateQueries({ queryKey: UseGetSystemLanguageKeyFn() });
      // Commercial keys are verified against the application URL, so a new one changes which of them are valid.
      queryClient.invalidateQueries({ queryKey: UseListLicenseKeysKeyFn() });
      queryClient.invalidateQueries({ queryKey: UseGetLicenseInformationKeyFn() });
      queryClient.invalidateQueries({ queryKey: UseGetLicenseServerStatusKeyFn() });
      setDraft(withoutKeys(['url', 'publicInternetUrl', 'defaultLanguage']));
      setServerDraft({});
    },
  });
  const { mutateAsync: saveVisibility, isPending: isSavingVisibility } = useUpdateResourceVisibilitySettings(
    undefined,
    {
      onSuccess(data) {
        queryClient.setQueryData(UseGetResourceVisibilitySettingsKeyFn(), data);
        setDraft(withoutKeys(['activityVisibility', 'listVisibility']));
      },
    },
  );
  const isSaving = isSavingSettings || isSavingVisibility;

  const isAppDirty = url !== savedUrl || publicInternetUrl !== savedPublicUrl || defaultLanguage !== savedLanguage;
  const isVisibilityDirty = activityVisibility !== savedActivityVisibility || listVisibility !== savedListVisibility;
  const savedServer = settings?.server;
  const serverChanges = changedServerSettings(savedServer, withTrimmedFrontendUrl(serverDraft));
  const isServerDirty = Object.keys(serverChanges).length > 0;
  const serverProblems = savedServer ? serverFieldProblems({ ...savedServer, ...serverChanges }) : [];
  const changeServer = (change: UpdateServerSettingsDto) => setServerDraft((current) => ({ ...current, ...change }));
  const isDirty = isAppDirty || isServerDirty || isVisibilityDirty;

  const trimmedUrl = url.trim();
  const trimmedPublicUrl = publicInternetUrl.trim();

  // Validated here rather than left to `isRequired` + `type="url"`. Those are native constraints,
  // and react-aria cancels the `invalid` event to suppress the browser's bubble (`useFormValidation`
  // calls `e.preventDefault()` and blanks `title`), so nothing would be shown unless a `<FieldError>`
  // has text to render. Native messages also follow the *browser* locale, which would hand a German
  // string to an operator running the UI in English.
  const { urlError, publicUrlError } = urlErrors(t, trimmedUrl, trimmedPublicUrl);

  const handleSave = async () => {
    if (isSaving) return;
    // Each store is written only when one of its fields changed, so a visibility-only edit is not
    // blocked by (or re-sends) the URLs.
    const saves: Promise<unknown>[] = [];
    if (isAppDirty || isServerDirty) {
      // Errors stay hidden until the first save attempt — flagging a half-typed URL red on every
      // keystroke is noise, not help.
      setHasAttemptedSave(true);
      if ((isAppDirty && (urlError || publicUrlError)) || serverProblems.length > 0) return;
      saves.push(
        saveSettings({
          body: {
            ...(isAppDirty && {
              app: {
                url: trimmedUrl,
                // `null`, not `undefined`: the write is gated on the key being present and
                // `JSON.stringify` drops undefined, so emptying the field would be a no-op that still
                // reports success.
                publicInternetUrl: trimmedPublicUrl || null,
                defaultLanguage,
              },
            }),
            ...(isServerDirty && { server: serverChanges }),
          },
        }),
      );
    }
    if (isVisibilityDirty) {
      // Only the fields that changed: the API accepts either one on its own.
      saves.push(
        saveVisibility({
          body: {
            ...(activityVisibility && activityVisibility !== savedActivityVisibility ? { activityVisibility } : {}),
            ...(listVisibility && listVisibility !== savedListVisibility ? { listVisibility } : {}),
          },
        }),
      );
    }
    if (saves.length === 0) return;

    // A part that saved has already left the draft (see the mutations' onSuccess); a part that failed
    // stays in it, so the save bar keeps offering to retry exactly what did not land.
    const results = await Promise.allSettled(saves);
    const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failure) {
      toast.apiError({ error: failure.reason as ApiError, t, tExists, baseTranslationKey: 'api' });
      return;
    }
    toast.success({ title: t('success.title'), description: t('success.description') });
  };

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
        {t('loading')}
      </div>
    );
  }

  return (
    <SettingsSection title={t('title')} description={t('description')}>
      {/* One group, so the key list is spaced like the rows above it and not like a section of its own. */}
      <div className="flex flex-col">
        {/* A real <form> so the fields' native constraints exist to be validated; submitting it (the
            Enter key) routes to the same guarded save the save bar uses. */}
        {/* `validationBehavior="aria"` is load-bearing, not decoration. RAC's Form defaults to
            "native" and sets `noValidate` only when it is not — so with the default, the browser's
            own constraint check runs first on implicit submission (Enter) and swallows the `submit`
            event whenever `isRequired`/`type="url"` fail. handleSave would never run, so
            hasAttemptedSave would never flip, so the FieldError would never render, and react-aria
            suppresses the native bubble on top: pressing Enter on an empty URL would do nothing at
            all. In "aria" mode the constraints become advisory (aria-required) and submit always
            reaches the guard below, which is the only validator now. */}
        <Form
          validationBehavior="aria"
          className="flex flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
        >
          <SettingsRow stacked label={t('inputs.url.label')} hint={t('inputs.url.description')}>
            <TextField
              isDisabled={isSaving}
              isRequired
              className="w-full"
              aria-label={t('inputs.url.label')}
              value={url}
              isInvalid={hasAttemptedSave && !!urlError}
              onChange={(next) => setDraft((current) => ({ ...current, url: next }))}
            >
              <Input type="url" />
              <FieldError>{urlError}</FieldError>
            </TextField>
          </SettingsRow>
          <SettingsRow stacked label={t('inputs.defaultLanguage.label')}>
            <Select
              aria-label={t('inputs.defaultLanguage.label')}
              value={defaultLanguage}
              onChange={(next) => {
                if (next === 'en' || next === 'de') setDraft((current) => ({ ...current, defaultLanguage: next }));
              }}
              items={[
                { key: 'en', label: 'English' },
                { key: 'de', label: 'Deutsch' },
              ]}
              isDisabled={isSaving}
              fullWidth
            />
          </SettingsRow>

          <SettingsRow
            stacked
            label={t('inputs.publicInternetUrl.label')}
            hint={t('inputs.publicInternetUrl.description')}
          >
            <TextField
              isDisabled={isSaving}
              className="w-full"
              aria-label={t('inputs.publicInternetUrl.label')}
              value={publicInternetUrl}
              isInvalid={hasAttemptedSave && !!publicUrlError}
              onChange={(next) => setDraft((current) => ({ ...current, publicInternetUrl: next }))}
            >
              <Input type="url" />
              <FieldError>{publicUrlError}</FieldError>
            </TextField>
          </SettingsRow>

          {savedServer && (
            <ServerFields
              saved={savedServer}
              draft={serverDraft}
              problems={hasAttemptedSave ? serverProblems : []}
              isDisabled={isSaving}
              onChange={changeServer}
            />
          )}

          <SettingsRow
            stacked
            hintId="list-visibility-hint"
            label={t('inputs.listVisibility.label')}
            hint={t(listVisibilityHintKey(isVisibilityError, listVisibility))}
          >
            <Select
              aria-label={t('inputs.listVisibility.label')}
              aria-describedby="list-visibility-hint"
              value={listVisibility}
              onChange={(next) => {
                const mode = LIST_VISIBILITY_MODES.find((candidate) => candidate === next);
                if (mode) setDraft((current) => ({ ...current, listVisibility: mode }));
              }}
              items={LIST_VISIBILITY_MODES.map((mode) => ({
                key: mode,
                label: t(`inputs.listVisibility.${mode}`),
              }))}
              isDisabled={isSaving || isVisibilityLoading || isVisibilityError}
              fullWidth
            />
          </SettingsRow>
          <SettingsRow
            stacked
            hintId="activity-visibility-hint"
            label={t('inputs.activityVisibility.label')}
            hint={t(activityVisibilityHintKey(isVisibilityError, activityVisibility))}
          >
            <Select
              aria-label={t('inputs.activityVisibility.label')}
              aria-describedby="activity-visibility-hint"
              value={activityVisibility}
              onChange={(next) => {
                const mode = ACTIVITY_VISIBILITY_MODES.find((candidate) => candidate === next);
                if (mode) setDraft((current) => ({ ...current, activityVisibility: mode }));
              }}
              items={ACTIVITY_VISIBILITY_MODES.map((mode) => ({
                key: mode,
                label: t(`inputs.activityVisibility.${mode}`),
              }))}
              isDisabled={isSaving || isVisibilityLoading || isVisibilityError}
              fullWidth
            />
          </SettingsRow>
          <input type="submit" hidden />
        </Form>

        {/* Outside the form: the keys save on their own, and the dialog's submit must not save this page. */}
        <LicenseKeys />
        {savedServer && (
          <LicenseServerSwitches
            licenseServerEnabled={serverDraft.licenseServerEnabled ?? savedServer.licenseServerEnabled ?? false}
            telemetryEnabled={serverDraft.telemetryEnabled ?? savedServer.telemetryEnabled ?? false}
            isDisabled={isSaving}
            onChange={changeServer}
          />
        )}
        <LicenseServer />
      </div>

      <SettingsSaveBar
        isDirty={isDirty}
        isSaving={isSaving}
        onSave={() => void handleSave()}
        onDiscard={() => {
          setDraft({});
          setServerDraft({});
        }}
      />
    </SettingsSection>
  );
}

export default GeneralSection;
