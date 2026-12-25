import { Button, DeviceReplacementReport, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useShellyTranslations } from '../i18n';
import { FlowsByHand } from './FlowsByHand';
import type { BackToWifi } from './useBackToWifi';

interface Props {
  back: BackToWifi;
  onContinue(): void;
}

export function BackDone({ back, onContinue }: Props) {
  const { t } = useShellyTranslations();
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
      <StatusAlert status="success">
        {t(back.variables?.mode === 'forget' ? 'zigbee.lost.forgotten' : 'zigbee.backDone')}
      </StatusAlert>
      {back.data && <DeviceReplacementReport flows={back.data.flows} hidden={back.data.hidden} />}
      <FlowsByHand flows={back.variables?.byHand ?? []} />
      <Button variant="secondary" onPress={onContinue}>
        {t('zigbee.continue')}
      </Button>
    </div>
  );
}
