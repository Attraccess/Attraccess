import { Link } from 'react-router-dom';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { NamedFlow } from './types';
import { useNamedFlowTranslations } from './useNamedFlowTranslations';

interface Props {
  flows: readonly NamedFlow[];
  /** Where a flow is repaired. */
  pathOf: (flowId: number) => string;
}

/** Above a list of flows: those that run nothing until somebody repairs them, each with a link to its repair. */
export function StoppedFlowsAlert({ flows, pathOf }: Readonly<Props>) {
  const { t } = useNamedFlowTranslations();
  const stopped = flows.filter((flow) => flow.stopped !== null);
  if (stopped.length === 0) return null;
  return (
    <StatusAlert
      status="danger"
      title={t('stoppedAlert.title', { count: stopped.length })}
      data-cy="stopped-flows-alert"
    >
      {t('stoppedAlert.description')}{' '}
      {stopped.map((flow, index) => (
        <span key={flow.id}>
          {index > 0 && ', '}
          <Link className="underline wrap-anywhere" to={pathOf(flow.id)}>
            {flow.name}
          </Link>
        </span>
      ))}
    </StatusAlert>
  );
}
