import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { ChartNoAxesCombinedIcon, Settings2Icon } from 'lucide-react';
import { SummaryCard } from './summary';
import { BillingDashboardTopupCard } from './topup';
import { useAuth } from '../../../hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { ModuleLicenseGate } from '../../../components/licenseRefusal/ModuleLicenseGate';

/** `/billing`. Without the `billing` module it explains why instead, and its cards send no request. */
export function BillingDashboardPage() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();

  const { hasPermission } = useAuth();

  return (
    <ModuleLicenseGate module="billing" title={t('title')} icon={<ChartNoAxesCombinedIcon />}>
      <div>
        <PageHeader
          title={t('title')}
          icon={<ChartNoAxesCombinedIcon />}
          actions={[
            {
              key: 'administration',
              label: t('actions.administration'),
              icon: <Settings2Icon />,
              isHidden: !hasPermission('billing.manage'),
              onPress: () => navigate('/billing/administration'),
            },
          ]}
        />

        <div className="flex flex-row flex-wrap gap-4">
          <BillingDashboardTopupCard className="flex-grow" />
          <SummaryCard transactionsPerPage={15} className="flex-grow" />
        </div>
      </div>
    </ModuleLicenseGate>
  );
}
