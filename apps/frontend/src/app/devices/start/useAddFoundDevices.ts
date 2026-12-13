import { useCustomDevicesCreateOne, type ApiError, type DiscoveredDeviceDto } from '@attraccess/react-query-client';
import { useState } from 'react';
import { getApiErrorMessage } from '../../../utils/apiError';
import { issuesOf, issueText } from '../form/issues';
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

function reasonOf(error: unknown, language: 'en' | 'de'): string {
  const issues = issuesOf(error);
  if (!issues) return getApiErrorMessage(error as ApiError | Error);
  return issues.map(({ path, message }) => `${path}: ${issueText(message, language)}`).join(', ');
}

/** Makes ordinary self-defined devices out of found ones, one after the other. One that fails stops no other. */
export function useAddFoundDevices(language: 'en' | 'de') {
  const refresh = useRefreshDevices();
  const { mutateAsync } = useCustomDevicesCreateOne();
  const [isAdding, setIsAdding] = useState(false);
  const [failed, setFailed] = useState<readonly FailedDevice[]>([]);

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
        failures.push({ name, reason: reasonOf(error, language) });
      }
    }
    setFailed(failures);
    setIsAdding(false);
    void refresh();
    return added;
  };

  return { add, isAdding, failed };
}
