import { useDevicesRunAction, type ApiError, type DeviceActionRunDto } from '@attraccess/react-query-client';
import { useRef, useState } from 'react';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { useOverviewTranslations } from './useOverviewTranslations';

interface Target {
  provider: string;
  deviceId: string;
  part: string;
}

/** Runs actions of one device as tests and remembers the last outcome of each. */
export function useRunDeviceAction({ provider, deviceId, part }: Readonly<Target>) {
  const { t } = useOverviewTranslations();
  const toast = useToastMessage();
  const { mutateAsync } = useDevicesRunAction();
  const [running, setRunning] = useState<string | null>(null);
  const [results, setResults] = useState<Readonly<Record<string, DeviceActionRunDto>>>({});

  // State is only current after the next render: a double press (a guarded action: on its confirm button) would run twice.
  const inFlight = useRef(false);

  const run = async (action: string, args: Record<string, unknown>, confirmed: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(action);
    try {
      const result = await mutateAsync({
        path: { provider, deviceId },
        body: { part, action, arguments: args, ...(confirmed ? { confirmed } : {}) },
      });
      setResults((before) => ({ ...before, [action]: result }));
    } catch (error) {
      toast.error({ title: t('actions.failed'), description: getApiErrorMessage(error as ApiError | Error) });
    } finally {
      inFlight.current = false;
      setRunning(null);
    }
  };

  return { run, running, results };
}
