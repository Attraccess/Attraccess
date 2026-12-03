import { PlusCircleIcon } from 'lucide-react';
import { familyAvailability } from '../capabilities';
import { CommissioningFlow } from '../commissioning/CommissioningFlow';
import { FabricSetupGate } from '../fabric-setup/FabricSetupGate';
import { useFabricSetup } from '../fabric-setup/FabricSetupContext';
import { useMatterTranslations } from '../i18n';
import { useMatterConnection } from '../MatterConnectionContext';
import { CommissioningStepsCard } from './CommissioningStepsCard';
import { FamilyNotice } from './FamilyNotice';
import { NotAvailableYet } from './NotAvailableYet';

/**
 * The full-page commissioning flow (never a modal). Visible with `matter.devices.commission`. While the connected
 * sidecar does not report `commissioning` as available, the page says why and renders no input. A user who may not read
 * the connection status gets the flow: the API refuses what the sidecar cannot do. The explanation lists the flow's own
 * steps under their labels in the step indicator.
 *
 * The flow, and with it the setup-code input, appears only once the fabric is ready (ATT-1464); before that the
 * fabric gate says why and leads to the setup.
 */
export function CommissioningTab() {
  const { t } = useMatterTranslations();
  const { status } = useMatterConnection();
  const { readiness } = useFabricSetup();
  const family = familyAvailability(status, 'commissioning');
  // Not connected: the fabric gate says so (the capabilities are unknown then, and so is the fabric).
  const unavailable = family === 'unavailable' || (status !== null && family === 'unknown' && readiness === 'ready');
  let content = <CommissioningFlow />;
  if (unavailable) {
    content = (
      <>
        <NotAvailableYet
          title={t('commissioning.emptyTitle')}
          icon={<PlusCircleIcon className="mt:h-8 mt:w-8" />}
          dataCy="matter-commissioning-empty"
        >
          <FamilyNotice family="commissioning" />
          <p>{t('commissioning.emptyText')}</p>
        </NotAvailableYet>
        <CommissioningStepsCard />
      </>
    );
  } else if (readiness !== 'ready') {
    content = <FabricSetupGate />;
  }
  return (
    <div className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-commissioning-tab">
      {content}
    </div>
  );
}
