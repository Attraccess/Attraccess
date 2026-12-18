import { PlusCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { familyAvailability } from '../capabilities';
import { CommissioningFlow } from '../commissioning/CommissioningFlow';
import { useCommissioningState } from '../commissioning/useCommissioningState';
import { FabricSetupGate } from '../fabric-setup/FabricSetupGate';
import { useFabricSetup } from '../fabric-setup/FabricSetupContext';
import { useMatterTranslations } from '../i18n';
import { useMatterConnection } from '../MatterConnectionContext';
import { CommissioningStepsCard } from './CommissioningStepsCard';
import { FamilyNotice } from './FamilyNotice';
import { NotAvailableYet } from './NotAvailableYet';

/**
 * The commissioning flow, inside the host's add page (never a modal). Offered with `matter.devices.commission`. While the connected
 * sidecar does not report `commissioning` as available, the page says why and renders no input. A user who may not read
 * the connection status gets the flow: the API refuses what the sidecar cannot do. The explanation lists the flow's own
 * steps under their labels in the step indicator.
 *
 * The flow, and with it the setup-code input, appears only once the fabric is ready (ATT-1464); before that the
 * fabric gate says why and leads to the setup. Once the tab saw the fabric ready, a passing `unreachable` answer (one
 * slow `fabric.get` while the sidecar is busy commissioning) keeps the flow mounted, so a running session and the code
 * being typed are not lost; only a definite answer (no fabric, not connected) brings the gate back.
 */
export function CommissioningTab({
  onAdded,
  onCancel,
}: Readonly<{ onAdded: (nodeId: string) => void; onCancel: () => void }>) {
  const { t } = useMatterTranslations();
  const { status } = useMatterConnection();
  const { readiness } = useFabricSetup();
  // Held here, not in the flow: the flow leaves the page while the sidecar is away, and a session that ended must
  // still say how when it is back.
  const commissioning = useCommissioningState();
  const [seenReady, setSeenReady] = useState(false);
  if (readiness === 'ready' && !seenReady) setSeenReady(true);
  else if (seenReady && readiness !== 'ready' && readiness !== 'unreachable') setSeenReady(false);
  const ready = readiness === 'ready' || (seenReady && readiness === 'unreachable');
  const family = familyAvailability(status, 'commissioning');
  // Not connected: the fabric gate says so (the capabilities are unknown then, and so is the fabric).
  const unavailable = family === 'unavailable' || (status !== null && family === 'unknown' && ready);
  let content = <CommissioningFlow state={commissioning} onAdded={onAdded} onCancel={onCancel} />;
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
  } else if (!ready) {
    content = <FabricSetupGate />;
  }
  return (
    <div className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-commissioning-tab">
      {content}
    </div>
  );
}
