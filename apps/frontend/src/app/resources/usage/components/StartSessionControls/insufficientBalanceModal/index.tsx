import { StandardModal, StatusDialog, useTranslations } from '@attraccess/plugins-frontend-ui';

import en from './en.json';
import de from './de.json';
import { useIsBillingHidden } from '../../../../../../components/licenseRefusal/useIsBillingHidden';
import { BillingDashboardTopupCard } from '../../../../../billing/dashboard/topup';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  desiredAmount?: number;
}

export function InsufficientBalanceModal(props: Props) {
  const { isOpen, onClose, desiredAmount } = props;

  const { t } = useTranslations({ en, de });
  const isBillingHidden = useIsBillingHidden();

  // Nobody sees balances or payments then, so no top-up: only an administrator can help.
  if (isBillingHidden) {
    return (
      <StatusDialog
        isOpen={isOpen}
        onClose={onClose}
        status="warning"
        title={t('hidden.title')}
        data-cy="start-refused-billing-hidden"
      >
        {t('hidden.description')}
      </StatusDialog>
    );
  }

  return (
    <StandardModal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="md"
      dialogProps={{ 'aria-label': t('title') }}
    >
      {() => (
        <BillingDashboardTopupCard
          title={t('title')}
          subtitle={t('description')}
          desiredAmount={desiredAmount}
          onProcessingComplete={onClose}
        />
      )}
    </StandardModal>
  );
}
