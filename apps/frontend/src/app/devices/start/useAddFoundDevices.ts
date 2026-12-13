import { useCustomDevicesCreateOne, type ApiError, type DiscoveredDeviceDto } from '@attraccess/react-query-client';
import { useState } from 'react';
import { getApiErrorMessage } from '../../../utils/apiError';
import { issuePlace, type NamedItems } from '../form/issuePlace';
import { issuesOf, issueText, type DeviceIssue } from '../form/issues';
import { useFormTranslations } from '../form/useFormTranslations';
import { useRefreshDevices } from '../shared/useRefreshDevices';

export interface AddedDevice {
  discoveryId: string;
  id: string;
  name: string;
}

interface FailedDevice {
  name: string;
  reason: string;
}

/** Makes ordinary self-defined devices out of found ones, one after the other. One that fails stops no other. */
export function useAddFoundDevices() {
  const { t, language } = useFormTranslations();
  const refresh = useRefreshDevices();
  const { mutateAsync } = useCustomDevicesCreateOne();
  const [isAdding, setIsAdding] = useState(false);
  const [failed, setFailed] = useState<readonly FailedDevice[]>([]);

  const issuesText = (issues: readonly DeviceIssue[], definition: NamedItems) =>
    issues
      .map((issue) =>
        t('issues.item', { place: issuePlace(issue.path, definition, t), message: issueText(issue, language) }),
      )
      .join(' · ');

  const add = async (devices: readonly DiscoveredDeviceDto[]): Promise<AddedDevice[]> => {
    setIsAdding(true);
    setFailed([]);
    const added: AddedDevice[] = [];
    const failures: FailedDevice[] = [];
    for (const { discoveryId, name, definition } of devices) {
      if (definition === null) continue;
      try {
        const { id } = await mutateAsync({ body: { name, definition } });
        added.push({ discoveryId, id, name });
      } catch (error) {
        const issues = issuesOf(error);
        const reason = issues
          ? issuesText(issues, definition as unknown as NamedItems)
          : getApiErrorMessage(error as ApiError | Error);
        failures.push({ name, reason });
      }
    }
    setFailed(failures);
    setIsAdding(false);
    void refresh();
    return added;
  };

  return { add, isAdding, failed };
}
