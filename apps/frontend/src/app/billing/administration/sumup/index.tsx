import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { SumUpIcon } from '../../../../components/icons/sumup.icon';
import { SumUpConfigurationCard } from './configuration';
import { SumUpReadersCard } from './readers';
import { ModuleLicenseGate } from '../../../../components/licenseRefusal/ModuleLicenseGate';

/** `/billing/administration/sumup`. Without the `billing` module it explains why instead, and polls no SumUp reader. */
export function SumUpPage() {
  const { t } = useTranslations({ en, de });

  return (
    <ModuleLicenseGate
      module="billing"
      title={t('title')}
      subtitle={t('subtitle')}
      icon={<SumUpIcon width={24} height={24} />}
      backTo="/billing/administration"
    >
      <div className="flex flex-col gap-4">
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          icon={<SumUpIcon width={24} height={24} />}
          backTo="/billing/administration"
        />

        <div className="flex flex-row flex-wrap gap-4 items-stretch">
          <SumUpConfigurationCard className="flex-grow" />

          <SumUpReadersCard className="flex-grow" />
        </div>
      </div>
    </ModuleLicenseGate>
  );
}
