import { useQueryClient } from '@tanstack/react-query';
import {
  type FirstTimeSetupStatusDto,
  useApplyFirstTimeSetupSettings,
  UseGetFirstTimeSetupStatusKeyFn,
  UseGetSystemSettingsKeyFn,
} from '@attraccess/react-query-client';
import { isSetupClosedError } from '../../../../utils/apiError';

/** Stores a license key without a sign-in; the API refuses an invalid one. For CommunityLicense and LicenseKeyForm. */
export function useSaveSetupLicense(onSuccess: () => void, onSetupClosed: () => void) {
  const queryClient = useQueryClient();
  const { mutate, isPending, error } = useApplyFirstTimeSetupSettings(undefined, {
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: UseGetSystemSettingsKeyFn() });
      // The API stores valid keys only. Known at once, also while a license that changes the plugins restarts the API.
      queryClient.setQueryData<FirstTimeSetupStatusDto>(
        UseGetFirstTimeSetupStatusKeyFn(),
        (status) => status && { ...status, stepsCompleted: { ...status.stepsCompleted, license: true } },
      );
      queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
      onSuccess();
    },
    onError(refusal) {
      if (isSetupClosedError(refusal)) onSetupClosed();
    },
  });
  return { save: (licenseKey: string) => mutate({ body: { app: { licenseKey } } }), isSaving: isPending, error };
}
