import { useMemo, useState } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetUsageBillingTransaction, useResourceUsageGetSession } from '@attraccess/react-query-client';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';
import { useAuth } from '../../../../../hooks/useAuth';
import { TransactionDetailsModalView } from '../../../../billing/dashboard/summary/transactionDetailsModal/TransactionDetailsModalView';
import { UsageNotesDrawer } from './drawer';
import { useUsageSessionProject } from '../../hooks/useUsageSessionProject';
import {
  attributedOperatingDurationForUsage,
  useCanViewOperatingDuration,
  useOperatingDuration,
} from '../../../operatingDuration';
import en from './translations/en';
import de from './translations/de';

export interface UsageNotesModalProps {
  isOpen: boolean;
  onClose: () => void;
  resourceId: number;
  usageId: number | null;
  onOpenBilling?: () => void;
}

export function UsageNotesModal(props: UsageNotesModalProps) {
  return props.isOpen && props.usageId !== null ? (
    <OpenUsageNotesModal key={props.usageId} {...props} usageId={props.usageId} />
  ) : null;
}

function OpenUsageNotesModal({
  resourceId,
  usageId,
  onClose,
  onOpenBilling,
}: UsageNotesModalProps & { usageId: number }) {
  const [transactionId, setTransactionId] = useState<number | null>(null);
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const { data: session, error, refetch } = useResourceUsageGetSession({ path: { resourceId, usageId } });
  const billingLicense = useModuleLicense('billing');
  // Without the billing module the lookup can only fail with 403, so it is not sent and nothing about billing shows.
  const isBillingLicensed = billingLicense.status === 'licensed';
  const isOwnSession = !!user && session?.userId === user.id;
  const showsBilling = isBillingLicensed && isOwnSession;
  const {
    data: billing,
    error: billingError,
    refetch: refetchBilling,
    isFetching: isFetchingBilling,
  } = useGetUsageBillingTransaction({ path: { usageId } }, undefined, {
    enabled: showsBilling,
  });
  const { resolveProjectId, updatingSessionIds, handleProjectChange } = useUsageSessionProject(resourceId);
  const canViewOperatingDuration = useCanViewOperatingDuration(resourceId);
  const range = useMemo(
    () => (session?.endTime ? { start: new Date(session.startTime), end: new Date(session.endTime) } : undefined),
    [session],
  );
  // Cancelled recovery candidates have an empty interval and no inferred operating duration.
  const isZeroDuration = !!range && range.start.getTime() === range.end.getTime();
  const {
    data: operatingDuration,
    error: operatingDurationError,
    refetch: refetchOperatingDuration,
    isFetching: isFetchingOperatingDuration,
  } = useOperatingDuration(resourceId, canViewOperatingDuration && !!session && !isZeroDuration, range);
  const relatedTransactionId = showsBilling ? billing?.transactionId : null;

  return (
    <>
      <UsageNotesDrawer
        isOpen
        onClose={onClose}
        session={session ?? null}
        error={!!error}
        onRetry={() => refetch()}
        billingError={showsBilling && !!billingError}
        onRetryBilling={() => refetchBilling()}
        isRetryingBilling={isFetchingBilling}
        operatingDurationError={canViewOperatingDuration && !isZeroDuration && !!operatingDurationError}
        onRetryOperatingDuration={() => refetchOperatingDuration()}
        isRetryingOperatingDuration={isFetchingOperatingDuration}
        projectLabel={t('projectSelectLabel')}
        projectPlaceholder={t('unassignedProject')}
        resolveProjectId={resolveProjectId}
        updatingSessionIds={updatingSessionIds}
        onProjectChange={handleProjectChange}
        operatingDurationMs={
          canViewOperatingDuration
            ? isZeroDuration
              ? 0
              : attributedOperatingDurationForUsage(operatingDuration, usageId)
            : undefined
        }
        onOpenBilling={
          relatedTransactionId != null ? (onOpenBilling ?? (() => setTransactionId(relatedTransactionId))) : undefined
        }
      />
      {transactionId !== null && user && (
        <TransactionDetailsModalView
          userId={user.id}
          transactionId={transactionId}
          isOpen
          onClose={() => setTransactionId(null)}
          renderUsageDetails={({ resourceId, usageId, onClose }) => (
            <UsageNotesModal
              isOpen
              resourceId={resourceId}
              usageId={usageId}
              onClose={onClose}
              onOpenBilling={onClose}
            />
          )}
        />
      )}
    </>
  );
}
