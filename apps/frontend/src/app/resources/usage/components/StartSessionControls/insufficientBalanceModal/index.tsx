import { StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';

import en from './en.json';
import de from './de.json';
import { BillingDashboardTopupCard } from '../../../../../billing/dashboard/topup';
import { useModuleLicense } from '../../../../../../components/licenseRefusal/useModuleLicense';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  desiredAmount?: number;
}

export function InsufficientBalanceModal(props: Props) {
  const { isOpen, onClose, desiredAmount } = props;

  const { t } = useTranslations({ en, de });
  const hasBilling = useModuleLicense('billing').status === 'licensed';

  if (!hasBilling) return null;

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
