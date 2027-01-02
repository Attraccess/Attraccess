import { FlowLink } from '@attraccess/plugins-frontend-ui';
import { useShellyTranslations } from '../i18n';
import type { HostDevice } from './api';

/** The flows that still name a Zigbee device which cannot be replaced any more. */
export function FlowsByHand({ flows }: { flows: HostDevice['flows'] }) {
  const { t } = useShellyTranslations();
  if (flows.length === 0) return null;
  return (
    <div className="sh:flex sh:flex-col sh:gap-1">
      <p>{t('zigbee.lost.flows')}</p>
      <ul className="sh:list-disc sh:pl-5">
        {flows.map((flow) => (
          <li key={flow.id}>
            <FlowLink flow={flow} />
          </li>
        ))}
      </ul>
    </div>
  );
}
