import { PageHeader, UserIdentity, UserSearch, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { ManualTransactionsCard } from './manualTransactions';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SummaryCard } from '../dashboard/summary';
import { SumUpIcon } from '../../../components/icons/sumup.icon';
import { BanknoteIcon } from 'lucide-react';
import { ManageBillingFactorCard } from './billingFactor';
import { ModuleLicenseGate } from '../../../components/licenseRefusal/ModuleLicenseGate';

/** The page of the `SummaryCard` transactions table (`transactions` prefix of `useTableUrlState`). */
const TRANSACTIONS_PAGE_PARAM = 'transactions.page';

/** `/billing/administration`. Without the `billing` module it explains why instead, and its cards send no request. */
export function BillingAdministrationPage() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();

  const [, setSearchParams] = useSearchParams();

  const [user, setUser] = useState<UserIdentity | null>(null);
  // Another user's transactions start on their first page; the sort stays.
  const selectUser = (next: UserIdentity | null) => {
    if (next?.id === user?.id) return;
    setUser(next);
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        params.delete(TRANSACTIONS_PAGE_PARAM);
        return params;
      },
      { replace: true },
    );
  };

  return (
    <ModuleLicenseGate module="billing" title={t('title')} icon={<BanknoteIcon />} backTo="/billing">
      <PageHeader
        title={t('title')}
        icon={<BanknoteIcon />}
        actions={[
          {
            key: 'sumup-settings',
            label: t('actions.sumupSettings'),
            icon: <SumUpIcon />,
            onPress: () => navigate('/billing/administration/sumup'),
          },
        ]}
        backTo="/billing"
      />

      <div className="flex flex-row flex-wrap gap-4">
        <section className="flex-grow w-full flex flex-col gap-4">
          <PageHeader title={t('inputs.user')} noMargin />
          <UserSearch onSelectionChange={selectUser} />
        </section>

        {user && (
          <>
            <ManageBillingFactorCard userId={user?.id as number} className="flex-grow" />
            <ManualTransactionsCard userId={user?.id as number} className="flex-grow" />
            <SummaryCard userId={user?.id as number} isDisabled={!user} className="w-full" />
          </>
        )}
      </div>
    </ModuleLicenseGate>
  );
}
