import { useEffect, useRef, useState } from 'react';
import {
  IdentityCheckState,
  useCancelTwoFactorIdentityCheck,
  useGetTwoFactorIdentityCheck,
  useStartTwoFactorIdentityCheck,
  type ApiError,
} from '@attraccess/react-query-client';
import { Button, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../../../../components/select';
import { useToastMessage } from '../../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import en from './en.json';
import de from './de.json';

const POLL_INTERVAL_MS = 2000;
/** How long a passed check can be used for a recovery (the server's IDENTITY_CHECK_VALIDITY_MS). */
export const PASSED_CHECK_VALIDITY_MS = 10 * 60 * 1000;

interface IdentityCardCheckProps {
  userId: number;
  readers: { id: number; name: string }[];
  /** The id of the passed check, or null while there is none. */
  onPassedChange: (checkId: string | null) => void;
}

/**
 * Arms a reader for a card tap and polls the check every 2 seconds until it passed or expired. A passed check is valid
 * for 10 minutes; after that it counts as expired here too. The parent remounts it (`key`) when the server refused the
 * check, so the administrator can start a new one.
 */
export function IdentityCardCheck({ userId, readers, onPassedChange }: Readonly<IdentityCardCheckProps>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const formatTime = useDateTimeFormatter({ showDate: false });
  const [readerId, setReaderId] = useState<string | undefined>(
    readers.length === 1 ? String(readers[0].id) : undefined,
  );
  const [checkId, setCheckId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const { mutate: cancelCheck } = useCancelTwoFactorIdentityCheck(undefined, {
    // Runs when the step closes: offline, the reader is still released once the connection is back.
    networkMode: 'online',
  });
  const { mutate: startCheck, isPending: isStarting } = useStartTwoFactorIdentityCheck(undefined, {
    onSuccess: (check) => setCheckId(check.id),
    onError: (error) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
  });
  const { data: check } = useGetTwoFactorIdentityCheck({ path: { userId, checkId: checkId ?? '' } }, undefined, {
    enabled: checkId !== null,
    refetchInterval: (query) =>
      query.state.data && query.state.data.state !== IdentityCheckState.ARMED ? false : POLL_INTERVAL_MS,
  });

  const armedUntil = check ? new Date(check.armedUntil).getTime() : 0;
  const secondsLeft = Math.max(0, Math.ceil((armedUntil - now) / 1000));
  // Polling stops at PASSED, so the end of a passed check's validity is worked out here.
  const validUntil = check?.passedAt ? new Date(check.passedAt).getTime() + PASSED_CHECK_VALIDITY_MS : null;
  const outdated =
    (check?.state === IdentityCheckState.ARMED && secondsLeft === 0) ||
    (check?.state === IdentityCheckState.PASSED && validUntil !== null && validUntil <= now);
  const state = outdated ? IdentityCheckState.EXPIRED : check?.state;
  const passedCheckId = state === IdentityCheckState.PASSED ? (check?.id ?? null) : null;

  useEffect(() => {
    onPassedChange(passedCheckId);
  }, [passedCheckId, onPassedChange]);

  useEffect(() => {
    if (state !== IdentityCheckState.PASSED || validUntil === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, validUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [state, validUntil]);

  useEffect(() => {
    if (state !== IdentityCheckState.ARMED) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state]);

  // Closing the dialog while the reader still waits for a card stops the wait.
  const armedCheckId = useRef<string | null>(null);
  armedCheckId.current = state === IdentityCheckState.ARMED ? checkId : null;
  const cancelRef = useRef(cancelCheck);
  cancelRef.current = cancelCheck;
  useEffect(
    () => () => {
      if (armedCheckId.current) cancelRef.current({ path: { userId, checkId: armedCheckId.current } });
    },
    [userId],
  );

  if (readers.length === 0) {
    return <p className="text-sm text-warning">{t('modal.card.noReaders')}</p>;
  }

  const stop = () => {
    if (checkId) cancelCheck({ path: { userId, checkId } });
    setCheckId(null);
    onPassedChange(null);
  };

  return (
    <div className="flex flex-col gap-3" data-cy="two-factor-recovery-card-check">
      <Select
        label={t('modal.card.readerLabel')}
        placeholder={t('modal.card.readerPlaceholder')}
        value={readerId}
        onChange={setReaderId}
        items={readers.map((reader) => ({ key: String(reader.id), label: reader.name }))}
        isDisabled={state === IdentityCheckState.ARMED}
        fullWidth
        data-cy="two-factor-recovery-reader-select"
      />
      {state === IdentityCheckState.ARMED && (
        <p className="text-sm" role="status">
          {t('modal.card.armed', { seconds: secondsLeft })}
        </p>
      )}
      {state === IdentityCheckState.PASSED && (
        <p className="text-sm text-success" role="status">
          {validUntil === null
            ? t('modal.card.passed')
            : t('modal.card.passedUntil', { time: String(formatTime(validUntil)) })}
        </p>
      )}
      {state === IdentityCheckState.EXPIRED && (
        <p className="text-sm text-warning" role="status">
          {t('modal.card.expired')}
        </p>
      )}
      {state === IdentityCheckState.USED && (
        <p className="text-sm text-warning" role="status">
          {t('modal.card.used')}
        </p>
      )}
      <div>
        {state === IdentityCheckState.ARMED ? (
          <Button variant="secondary" onPress={stop} data-cy="two-factor-recovery-card-cancel-button">
            {t('modal.card.cancel')}
          </Button>
        ) : (
          <Button
            variant="secondary"
            isPending={isStarting}
            isDisabled={!readerId || isStarting || state === IdentityCheckState.PASSED}
            onPress={() => {
              setNow(Date.now());
              startCheck({ path: { userId }, body: { readerId: Number(readerId) } });
            }}
            data-cy="two-factor-recovery-card-start-button"
          >
            {t('modal.card.start')}
          </Button>
        )}
      </div>
    </div>
  );
}
