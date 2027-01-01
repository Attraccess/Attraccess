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
  const billing = useModuleLicense('billing').status;

  // Kept when the license could not be read: the API refused the start for the balance, so billing is on.
  if (billing === 'missing') return null;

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
