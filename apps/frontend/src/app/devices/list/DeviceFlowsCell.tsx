import type { DeviceFlowDto } from '@attraccess/react-query-client';
import { FlowLink } from '@attraccess/plugins-frontend-ui';
import { useListTranslations } from './useListTranslations';

const MOST_SHOWN = 2;

/** The first flows that use a device; its own page has all of them. */
export function DeviceFlowsCell({ flows }: Readonly<{ flows: readonly DeviceFlowDto[] }>) {
  const { t } = useListTranslations();
  if (flows.length === 0) return '—';
  return (
    <ul className="min-w-32 max-w-60 text-sm">
      {flows.slice(0, MOST_SHOWN).map((flow) => (
        <li key={flow.id}>
          <FlowLink flow={flow} />
        </li>
      ))}
      {flows.length > MOST_SHOWN && <li className="text-muted">{t('more', { count: flows.length - MOST_SHOWN })}</li>}
    </ul>
  );
}
