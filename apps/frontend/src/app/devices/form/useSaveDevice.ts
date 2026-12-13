import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import { useCustomDevicesCreateOne, useCustomDevicesUpdateOne, type ApiError } from '@attraccess/react-query-client';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToastMessage } from '../../../components/toastProvider';
import { getApiErrorMessage } from '../../../utils/apiError';
import { devicePath } from '../shared/devicePaths';
import { useRefreshDevices } from '../shared/useRefreshDevices';
import { issuesOf, type DeviceIssue } from './issues';
import type { DeviceDraft } from './model/draft';
import { definitionOf } from './model/definitionOf';
import { useFormTranslations } from './useFormTranslations';

/** Creates or updates a device and then opens its page. What the API does not accept is given to `onIssues`. */
export function useSaveDevice(deviceId: string | undefined, onIssues: (issues: readonly DeviceIssue[]) => void) {
  const { t } = useFormTranslations();
  const toast = useToastMessage();
  const navigate = useNavigate();
  const refresh = useRefreshDevices();
  const create = useCustomDevicesCreateOne();
  const update = useCustomDevicesUpdateOne();
  const [savedId, setSavedId] = useState<string | null>(null);

  // After the render that tells the guard against unsaved changes that there are none any more.
  useEffect(() => {
    if (savedId !== null) navigate(devicePath({ provider: CUSTOM_DEVICE_PROVIDER, id: savedId }), { replace: true });
  }, [savedId, navigate]);

  const save = async (draft: DeviceDraft) => {
    const body = { name: draft.name.trim(), definition: definitionOf(draft) };
    if (body.name === '') return onIssues([{ path: 'name', message: 'Enter a name.' }]);
    onIssues([]);
    try {
      const { id } = await (deviceId === undefined
        ? create.mutateAsync({ body })
        : update.mutateAsync({ path: { id: deviceId }, body }));
      toast.success({ title: t(deviceId === undefined ? 'created' : 'saved') });
      void refresh();
      setSavedId(id);
    } catch (error) {
      const issues = issuesOf(error);
      if (issues) onIssues(issues);
      else toast.error({ title: t('saveError'), description: getApiErrorMessage(error as ApiError | Error) });
    }
  };

  return { save, isSaving: create.isPending || update.isPending, isSaved: savedId !== null };
}
