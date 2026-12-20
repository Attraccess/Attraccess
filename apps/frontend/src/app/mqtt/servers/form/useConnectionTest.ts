import {
  useMqttServersTestConnection,
  type MqttConnectionTestResult,
  type TestMqttConnectionDto,
} from '@attraccess/react-query-client';
import { useCallback, useState } from 'react';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { connectionFingerprint, type MqttServerFormValues } from './serverForm';

export interface ConnectionTestState {
  result: MqttConnectionTestResult | null;
  /** The test could not be run at all (as opposed to a test that found a failing step). */
  requestError: string | null;
  isRunning: boolean;
  /** The form changed after the test ran, so the result no longer describes it. */
  isOutdated: boolean;
  run: () => Promise<MqttConnectionTestResult | null>;
}

interface Options {
  values: MqttServerFormValues;
  /** Edit only: the saved server, whose saved password a test without a typed one uses. */
  serverId?: number;
  clearPassword?: boolean;
}

/** Runs the connection test against the form's current values and remembers which values it tested. */
export function useConnectionTest({ values, serverId, clearPassword = false }: Options): ConnectionTestState {
  const mutation = useMqttServersTestConnection();
  const [result, setResult] = useState<MqttConnectionTestResult | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [testedFingerprint, setTestedFingerprint] = useState<string | null>(null);
  const fingerprint = connectionFingerprint(values, clearPassword);

  const run = useCallback(async () => {
    const body: TestMqttConnectionDto = {
      host: values.host.trim(),
      port: values.port,
      useTls: values.useTls,
      ...(values.useTls
        ? {
            caCert: values.caCert || undefined,
            tlsServername: values.tlsServername || undefined,
            tlsInsecure: values.tlsInsecure,
          }
        : {}),
      username: values.username || undefined,
      password: values.password || undefined,
      clientId: values.clientId || undefined,
      ...(serverId === undefined ? {} : { serverId, clearPassword }),
    };
    setRequestError(null);
    setTestedFingerprint(fingerprint);
    try {
      const response = (await mutation.mutateAsync({ body })) as MqttConnectionTestResult;
      setResult(response);
      return response;
    } catch (err) {
      setResult(null);
      setRequestError(getApiErrorMessage(err as Error));
      return null;
    }
  }, [values, serverId, clearPassword, fingerprint, mutation]);

  return {
    result,
    requestError,
    isRunning: mutation.isPending,
    isOutdated: (result !== null || requestError !== null) && testedFingerprint !== fingerprint,
    run,
  };
}
