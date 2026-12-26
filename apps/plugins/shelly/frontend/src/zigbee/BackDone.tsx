import { Button, DeviceReplacementReport, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useShellyTranslations } from '../i18n';
import { FlowsByHand } from './FlowsByHand';
import { StepHeading } from './StepHeading';
import { StillListed } from './StillListed';
import type { BackToWifi } from './useBackToWifi';

interface Props {
  back: BackToWifi;
  onContinue(): void;
}

export function BackDone({ back, onContinue }: Props) {
  const { t } = useShellyTranslations();
  const report = back.data?.report;
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
      <StatusAlert status="success">
        <StepHeading>{t(back.variables?.mode === 'forget' ? 'zigbee.lost.forgotten' : 'zigbee.backDone')}</StepHeading>
      </StatusAlert>
      {back.data?.stillListed && back.variables && <StillListed deviceId={back.variables.deviceId} />}
      {report && <DeviceReplacementReport flows={report.flows} hidden={report.hidden} />}
      <FlowsByHand flows={back.variables?.byHand ?? []} />
      <Button variant="secondary" onPress={onContinue}>
        {t('zigbee.continue')}
      </Button>
    </div>
  );
}
