import {
  useMqttServersTestConnection,
  type MqttConnectionTestResult,
  type TestMqttConnectionDto,
} from '@attraccess/react-query-client';
import { useCallback, useRef, useState } from 'react';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { clientIdBody } from './clientIdForm';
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

function withoutEmpty(fields: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => !!entry[1]));
}

/** Runs the connection test against the form's current values and remembers which values it tested. */
export function useConnectionTest({ values, serverId, clearPassword = false }: Options): ConnectionTestState {
  const mutation = useMqttServersTestConnection();
  const [result, setResult] = useState<MqttConnectionTestResult | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [testedFingerprint, setTestedFingerprint] = useState<string | null>(null);
  const fingerprint = connectionFingerprint(values, clearPassword);
  // Only the latest run may set the result: an earlier one that answers late would show settings no longer tested.
  const latestRun = useRef(0);

  const run = useCallback(async () => {
    const thisRun = ++latestRun.current;
    const body: TestMqttConnectionDto = {
      host: values.host.trim(),
      port: values.port,
      useTls: values.useTls,
      ...(values.useTls ? { tlsInsecure: values.tlsInsecure } : {}),
      // Empty optional fields are left out; without a typed password the API uses the saved one of `serverId`.
      ...withoutEmpty({
        caCert: values.useTls ? values.caCert : undefined,
        tlsServername: values.useTls ? values.tlsServername : undefined,
        username: values.username,
        // "Clear saved password" tests without one, as Save would store none.
        password: clearPassword ? undefined : values.password,
      }),
      ...clientIdBody(values),
      ...(serverId === undefined ? {} : { serverId, clearPassword }),
    };
    setRequestError(null);
    setTestedFingerprint(fingerprint);
    try {
      const response = (await mutation.mutateAsync({ body })) as MqttConnectionTestResult;
      if (thisRun !== latestRun.current) return null;
      setResult(response);
      return response;
    } catch (err) {
      if (thisRun !== latestRun.current) return null;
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
