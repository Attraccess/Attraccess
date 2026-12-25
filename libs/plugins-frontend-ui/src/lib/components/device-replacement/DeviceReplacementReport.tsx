import type { ReplacementFlowDto, ReplacementHiddenDto } from '@attraccess/react-query-client';
import { useTranslations } from '../../i18n';
import { FlowLink } from '../flows-using-device';
import de from './de.json';
import en from './en.json';

interface DeviceReplacementReportProps {
  flows: readonly ReplacementFlowDto[];
  /** Flows of resources the person may not see, which are only counted. */
  hidden: ReplacementHiddenDto;
}

/** What replacing a device does to the flows that name it, and why a flow stays as it is. */
export function DeviceReplacementReport({ flows, hidden }: Readonly<DeviceReplacementReportProps>) {
  const { t, language } = useTranslations({ en, de });
  const groups = (['converted', 'convertible', 'conflict'] as const)
    .map((status) => ({ status, entries: flows.filter((flow) => flow.status === status) }))
    .filter((group) => group.entries.length > 0);
  if (groups.length === 0 && !hidden.converted && !hidden.conflicts) return <p>{t('none')}</p>;
  return (
    <div className="flex flex-col gap-3" data-cy="device-replacement-report">
      {groups.map(({ status, entries }) => (
        <section key={status}>
          <h3 className="font-medium">{t(status === 'conflict' ? 'conflicts' : status)}</h3>
          <ul className="list-disc pl-5 wrap-anywhere">
            {entries.map((flow) => (
              <li key={flow.flowId}>
                <FlowLink
                  flow={{
                    id: flow.flowId,
                    name: flow.name,
                    enabled: true,
                    stopped: false,
                    resourceId: flow.resourceId,
                    resourceName: flow.resourceName,
                  }}
                  opensNewTab
                />
                {flow.conflicts.length > 0 && (
                  <ul className="text-sm text-muted">
                    {flow.conflicts.map((conflict) => (
                      <li key={`${conflict.nodeId} ${conflict.code} ${conflict.text.en}`}>
                        {conflict.nodeType ? `${t(`node.${conflict.nodeType.split('.')[0]}`)}: ` : ''}
                        {conflict.text[language]}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {hidden.converted > 0 && <p>{t('hiddenConverted', { count: hidden.converted })}</p>}
      {hidden.conflicts > 0 && <p>{t('hiddenConflicts', { count: hidden.conflicts })}</p>}
    </div>
  );
}
