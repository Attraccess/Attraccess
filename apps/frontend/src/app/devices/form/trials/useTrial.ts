import { useState } from 'react';
import type { ApiError } from '@attraccess/react-query-client';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { useDeviceForm } from '../DeviceFormContext';
import { issuesOf } from '../issues';
import { definitionOf } from '../model/definitionOf';
import { useFormTranslations } from '../useFormTranslations';

interface TriedDevice {
  /** The form as it stands; only what is tried out has to be complete. */
  definition: Record<string, unknown>;
  /** The saved device whose stored secrets are used. */
  deviceId?: string;
}

/** Runs one of the test tools of the form. What is missing for it is shown at the fields. */
export function useTrial<Result>(run: (device: TriedDevice) => Promise<Result>) {
  const { t } = useFormTranslations();
  const { draft, kind, deviceId, clearIssues, showIssues } = useDeviceForm();
  const [result, setResult] = useState<Result | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const start = async () => {
    clearIssues();
    setResult(null);
    setProblem(null);
    setIsPending(true);
    try {
      setResult(await run({ definition: definitionOf(draft, kind), deviceId }));
    } catch (error) {
      const found = issuesOf(error);
      if (found) showIssues(found);
      setProblem(found ? t('trials.invalid') : getApiErrorMessage(error as ApiError | Error));
    } finally {
      setIsPending(false);
    }
  };
  return { start, result, problem, isPending };
}
