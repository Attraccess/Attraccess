import { Alert, AlertContent, AlertDescription, AlertTitle, Link } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetResourceMeteringStatus,
  UseGetResourceMeteringStatusKeyFn,
  useRetryResourceMeteringSettlement,
  useWaiveResourceMeteringSettlement,
} from '@attraccess/react-query-client';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useAuth } from '../../../../../hooks/useAuth';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import de from './de.json';
import en from './en.json';

/** Metering status is only readable with billing.manage, so nothing is requested or shown otherwise. */
function useMeteringStatus(resourceId: number, enabled: boolean) {
  const { hasPermission } = useAuth();
  return useGetResourceMeteringStatus({ path: { resourceId } }, undefined, {
    enabled: enabled && hasPermission('billing.manage'),
    refetchInterval: 15_000,
  });
}

export function MeterSetupNotice({ resourceId }: { resourceId: number }) {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const { data: status } = useMeteringStatus(resourceId, true);
  // A shared-needs-collect problem only matters for a meter that is split between sessions.
  const problemsOf = (meter: NonNullable<typeof status>['meters'][number]) =>
    meter.problems.filter((problem) => problem !== 'shared-needs-collect' || meter.allocation === 'shared');
  const incomplete =
    status?.meters.filter(
      (meter) =>
        (meter.creditsPerUnit > 0 && !meter.configured) ||
        meter.problems.includes('in-disabled-flow') ||
        (meter.allocation === 'shared' && meter.problems.includes('shared-needs-collect')),
    ) ?? [];
  if (!hasPermission('billing.manage') || !incomplete.length) return null;
  // Sessions can still start when no meter lacks its setup: some cannot be split, or have nodes in a switched-off flow.
  const kind = incomplete.some((meter) => meter.creditsPerUnit > 0 && !meter.configured)
    ? 'setup'
    : incomplete.some((meter) => meter.problems.includes('in-disabled-flow'))
      ? 'disabled'
      : 'sharing';

  return (
    <Alert status="warning" data-cy="meter-setup-notice">
      <AlertContent>
        <AlertTitle>{t(kind === 'setup' ? 'setup.title' : `setup.${kind}Title`)}</AlertTitle>
        <AlertDescription>{t(kind === 'setup' ? 'setup.description' : `setup.${kind}Description`)}</AlertDescription>
        <ul className="list-disc pl-4 text-sm">
          {incomplete.flatMap((meter) =>
            problemsOf(meter).map((problem) => (
              <li key={`${meter.meterId}:${problem}`}>
                {meter.name}: {t(`setup.problems.${problem}`)}
              </li>
            )),
          )}
        </ul>
        {hasPermission('resources.update') && <Link href={`/resources/${resourceId}/flows`}>{t('setup.action')}</Link>}
      </AlertContent>
    </Alert>
  );
}

export function EnergySettlementNotices({ resourceId }: { resourceId: number }) {
  const { hasPermission } = useAuth();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { data: status } = useMeteringStatus(resourceId, true);

  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: UseGetResourceMeteringStatusKeyFn({ path: { resourceId } }),
    });
  const onError = (error: Error) => toast.apiError({ error, t, tExists, baseTranslationKey: 'api' });

  const retry = useRetryResourceMeteringSettlement(undefined, {
    onSuccess: () => {
      toast.success({ title: t('unsettled.retried.title'), description: t('unsettled.retried.description') });
      refresh();
    },
    onError: (error: Error) => {
      onError(error);
      refresh();
    },
  });
  const waive = useWaiveResourceMeteringSettlement(undefined, {
    onSuccess: () => {
      toast.success({ title: t('unsettled.waived.title'), description: t('unsettled.waived.description') });
      refresh();
    },
    onError,
  });

  if (!hasPermission('billing.manage') || !status?.unsettled.length) return null;

  return (
    <div className="flex flex-col gap-2" data-cy="energy-settlement-notices">
      {status.unsettled.map((session) => {
        const kind = session.status === 'pending' ? 'pending' : 'failed';
        return (
          <Alert key={session.sessionId} status={kind === 'pending' ? 'warning' : 'danger'}>
            <AlertContent>
              <AlertTitle>
                {session.meterName}: {t(`unsettled.${kind}.title`)}
              </AlertTitle>
              <AlertDescription>{t(`unsettled.${kind}.description`, { usageId: session.usageId })}</AlertDescription>
              {session.reason && (
                <AlertDescription>{t('unsettled.reason', { reason: session.reason })}</AlertDescription>
              )}
              {session.latestValue !== null && (
                <AlertDescription>{t('unsettled.lastReading', { value: session.latestValue })}</AlertDescription>
              )}
              {session.retryable && <AlertDescription>{t('unsettled.retryHint')}</AlertDescription>}
              <AlertDescription>{t('unsettled.waiveHint')}</AlertDescription>
              <div className="mt-2 flex flex-wrap gap-2">
                {session.retryable && (
                  <Button
                    size="sm"
                    variant="primary"
                    isPending={retry.isPending}
                    onPress={() => retry.mutate({ path: { resourceId, sessionId: session.sessionId } })}
                  >
                    {t('unsettled.retry')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  isPending={waive.isPending}
                  onPress={() => waive.mutate({ path: { resourceId, sessionId: session.sessionId } })}
                >
                  {t('unsettled.waive')}
                </Button>
              </div>
            </AlertContent>
          </Alert>
        );
      })}
    </div>
  );
}
