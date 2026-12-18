import type { ApiError } from '@attraccess/react-query-client';
import { useEffect, useState } from 'react';
import { useToastMessage } from '../../../components/toastProvider';
import { getApiErrorMessage } from '../../../utils/apiError';
import { useRefreshDevices } from '../shared/useRefreshDevices';
import type { DeviceKindApi, SaveBody } from './deviceKindApi';
import { issuesOf, type DeviceIssue } from './issues';
import { useFormTranslations } from './useFormTranslations';

/** Creates or updates a device and then tells `onSaved`. What the API does not accept is given to `onIssues`. */
export function useSaveDevice(
  api: DeviceKindApi,
  deviceId: string | undefined,
  onIssues: (issues: readonly DeviceIssue[]) => void,
  onSaved: (id: string) => void,
) {
  const { t } = useFormTranslations();
  const toast = useToastMessage();
  const refresh = useRefreshDevices();
  const [savedId, setSavedId] = useState<string | null>(null);

  // After the render that tells the guard against unsaved changes that there are none any more.
  useEffect(() => {
    if (savedId !== null) onSaved(savedId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Once per save.
  }, [savedId]);

  const save = async (body: SaveBody) => {
    onIssues([]);
    try {
      const { id } = await api.save(deviceId, body);
      toast.success({ title: t(deviceId === undefined ? 'created' : 'saved') });
      void refresh();
      setSavedId(id);
    } catch (error) {
      const issues = issuesOf(error);
      if (issues) onIssues(issues);
      else toast.error({ title: t('saveError'), description: getApiErrorMessage(error as ApiError | Error) });
    }
  };

  return { save, isSaved: savedId !== null };
}
