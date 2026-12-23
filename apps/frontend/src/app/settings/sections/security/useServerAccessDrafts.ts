import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  ServerSettingsDto,
  UpdateServerSettingsDto,
  UseGetNetworkRestrictionSettingsKeyFn,
  UseGetSystemSettingsKeyFn,
  useGetNetworkRestrictionStatusKey,
  useGetSystemSettings,
  useUpdateSystemSettings,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { changedServerSettings, isWithinLimits } from '../../serverSettings';
import { isValidTrustProxy } from './serverAccess/isValidTrustProxy';
import { mcpClientsProblem, McpClientsProblem } from './serverAccess/mcpClientsProblem';
import en from './serverAccess/en.json';
import de from './serverAccess/de.json';

export interface ServerAccessDrafts {
  saved: ServerSettingsDto | undefined;
  isLoading: boolean;
  /** The settings as shown: the edited value where there is one, the saved value otherwise. */
  shown: ServerSettingsDto | undefined;
  change: (change: UpdateServerSettingsDto) => void;
  isTrustProxyInvalid: boolean;
  isCookieAgeInvalid: boolean;
  mcpProblem: McpClientsProblem | null;
  isDirty: boolean;
  isSaving: boolean;
  isSaveDisabled: boolean;
  /** The server's reason for refusing the last save. */
  error: string | null;
  save: () => Promise<void>;
  discard: () => void;
}

/** Unsaved edits of who may reach the server, shared by ServerAccessCard (the form) and SecuritySaveBar (save/discard). */
export function useServerAccessDrafts(): ServerAccessDrafts {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { data: settings, isLoading } = useGetSystemSettings();
  const update = useUpdateSystemSettings();
  const [draft, setDraft] = useState<UpdateServerSettingsDto>({});
  const [error, setError] = useState<string | null>(null);

  const saved = settings?.server;
  const shown = saved && ({ ...saved, ...draft } as ServerSettingsDto);
  const changes = changedServerSettings(saved, draft);
  const isDirty = Object.keys(changes).length > 0;
  // Only edited values: one copied from an earlier version may lie outside the limits and must not block other changes.
  const isTrustProxyInvalid = !isValidTrustProxy(changes.trustProxy ?? '');
  const isCookieAgeInvalid =
    changes.sessionCookieMaxAgeMs !== undefined &&
    !isWithinLimits('sessionCookieMaxAgeMs', changes.sessionCookieMaxAgeMs);
  const mcpProblem = mcpClientsProblem(changes.mcpOauthClients ?? '');

  const discard = () => {
    setDraft({});
    setError(null);
  };

  const save = async () => {
    setError(null);
    try {
      const next = await update.mutateAsync({ body: { server: changes } });
      // Prime from the response and release the draft in the same tick, like the other groups of this page.
      queryClient.setQueryData(UseGetSystemSettingsKeyFn(), next);
      setDraft({});
    } catch (failure) {
      const message = getApiErrorMessage(failure as ApiError);
      setError(message);
      toast.error({ title: t('error.title'), description: message });
      return;
    }
    // The trusted proxies decide which address the server sees for this browser.
    void queryClient.invalidateQueries({ queryKey: UseGetNetworkRestrictionSettingsKeyFn() });
    void queryClient.invalidateQueries({ queryKey: [useGetNetworkRestrictionStatusKey] });
    toast.success({ title: t('saved.title'), description: t('saved.description') });
  };

  return {
    saved,
    isLoading,
    shown,
    change: (next) => setDraft((current) => ({ ...current, ...next })),
    isTrustProxyInvalid,
    isCookieAgeInvalid,
    mcpProblem,
    isDirty,
    isSaving: update.isPending,
    isSaveDisabled: isTrustProxyInvalid || isCookieAgeInvalid || mcpProblem !== null,
    error,
    save,
    discard,
  };
}
