import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  type FirstTimeSetupStatusDto,
  useGetFirstTimeSetupStatus,
  UseGetFirstTimeSetupStatusKeyFn,
  useGetSystemLanguage,
  UseGetSystemLanguageKeyFn,
} from '@attraccess/react-query-client';

/** How often the wizard looks for what happens elsewhere: a license that arrives, an address that is confirmed. */
const POLL_MS = 5_000;
/** A request without an answer counts as failed after this time. */
const LOAD_TIMEOUT_MS = 8_000;

function pollInterval(status: FirstTimeSetupStatusDto | undefined): number | false {
  if (!status) return POLL_MS;
  const { license, admin, adminEmailVerified } = status.stepsCompleted ?? {};
  const waitsForLicense = status.available && !license && !admin;
  const waitsForConfirmation = admin && !adminEmailVerified;
  return waitsForLicense || waitsForConfirmation ? POLL_MS : false;
}

/** The setup status and the system language, which decide the step to open. For the wizard. */
export function useSetupStatus() {
  const queryClient = useQueryClient();
  const {
    data: status,
    isLoading: isLoadingStatus,
    isError,
  } = useGetFirstTimeSetupStatus({}, undefined, { refetchInterval: ({ state: { data } }) => pollInterval(data) });
  const { data: systemLanguage, isLoading: isLoadingLanguage } = useGetSystemLanguage();
  const [loading, setLoading] = useState<'first' | 'failed' | 'retry'>('first');

  // Once only: a later request must not take the open form away.
  const wasReady = useRef(false);
  wasReady.current ||= !!status && !isLoadingStatus && !isLoadingLanguage;
  const isReady = wasReady.current;

  // Not just `isError`: every new try in the background resets it, and the page would go back to the spinner.
  // A retry ends with its own answer: stopping the request before it brings the old error back for a moment.
  useEffect(() => {
    if (isError) setLoading((current) => (current === 'retry' ? current : 'failed'));
  }, [isError]);
  useEffect(() => {
    if (isReady || loading === 'failed') return;
    const timer = setTimeout(() => setLoading('failed'), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [isReady, loading]);

  const lastRetry = useRef(0);
  const retry = useCallback(async () => {
    lastRetry.current += 1;
    const thisRetry = lastRetry.current;
    setLoading('retry');
    const keys = [UseGetFirstTimeSetupStatusKeyFn(), UseGetSystemLanguageKeyFn()];
    // A request without an answer would otherwise be waited for again.
    await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
    await Promise.all(keys.map((queryKey) => queryClient.refetchQueries({ queryKey })));
    if (thisRetry === lastRetry.current) setLoading('failed');
  }, [queryClient]);

  return {
    status,
    isLanguageConfigured: !!systemLanguage?.configured,
    isReady,
    hasFailed: loading !== 'first',
    isRetrying: loading === 'retry',
    retry,
  };
}
