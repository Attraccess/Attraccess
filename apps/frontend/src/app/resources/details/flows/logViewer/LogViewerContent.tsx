import {
  Accordion,
  AccordionItem,
  AccordionHeading,
  AccordionTrigger,
  AccordionPanel,
  AccordionBody,
  Chip,
  Separator,
  TextArea,
  ToggleButton,
} from '@heroui/react';
import { CircleDotIcon, CircleIcon, PartyPopperIcon, TriangleAlertIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, PageHeader, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceFlowLog, ResourceFlowLogType, ResourceFlowNodeDto } from '@attraccess/react-query-client';
import { useCallback, useMemo } from 'react';
import de from './de.json';
import en from './en.json';
import nodeTranslationsDe from '../node/de.json';
import nodeTranslationsEn from '../node/en.json';
import { useFlowContext, useFlowLogsContext } from '../context/index';
import { newestUniqueLogs } from './newestUniqueLogs';
import { DownloadLogsMenu } from './DownloadLogsMenu';
import { prettyPayload } from './prettyPayload';
import { triggerNodeOfRun } from './triggerNodeOfRun';
import { flowEditorPath, useFlowCanvasQuery, useFlowNodeSchemasQuery, useOwnerFlowsQuery } from '../flowOwner';
import { LogFlowFilter } from './LogFlowFilter';
import { flowIdsOfFilter, useLogFlowFilter, type LogFlowFilter as FlowFilterChoice } from './useLogFlowFilter';
import { useNodesOfFlows } from './useNodesOfFlows';

const THIS_FLOW: FlowFilterChoice = { mode: 'this' };

interface LogViewerContentProps {
  /** Entries downloaded from the server's recording during this page visit. */
  recordedLogs: ResourceFlowLog[];
  isRecording: boolean;
  confettiEnabled: boolean;
  onConfettiEnabledChange: (enabled: boolean) => void;
}

/**
 * The open log drawer's body. It is the only part of the log viewer that reads the live entries, so a closed
 * drawer costs nothing while a busy flow streams entries.
 */
export function LogViewerContent(props: Readonly<LogViewerContentProps>) {
  const { recordedLogs, isRecording } = props;
  const { t, tExists } = useTranslations({
    de: { ...de, nodes: nodeTranslationsDe.nodes },
    en: { ...en, nodes: nodeTranslationsEn.nodes },
  });

  const { owner } = useFlowContext();
  const { liveLogs: sseLogs, isPausedForInactivity } = useFlowLogsContext();

  const { data: flowData } = useFlowCanvasQuery(owner);
  const { data: nodeSchemas } = useFlowNodeSchemasQuery(owner);
  const { data: ownerFlows, isError: ownerFlowsFailed } = useOwnerFlowsQuery(owner);
  const { filter: chosenFilter, setFilter } = useLogFlowFilter(owner);
  // With a single flow there is nothing to choose: the filter is hidden and the open flow is shown. So it is when the
  // flow list fails to load, since the filter could not be changed then.
  const hasOtherFlows = (ownerFlows?.length ?? 0) > 1;
  const filter = ownerFlowsFailed || (ownerFlows && !hasOtherFlows) ? THIS_FLOW : chosenFilter;
  const shownFlowIds = flowIdsOfFilter(filter, owner.flowId);

  const nodeTitle = useCallback(
    (node?: ResourceFlowNodeDto) => {
      const nodeType = node?.type ?? 'flow';
      const titleKey = 'nodes.' + nodeType + '.title';
      if (tExists(titleKey)) {
        return t(titleKey);
      }

      return nodeSchemas?.find((schema) => schema.type === nodeType)?.label ?? nodeType;
    },
    [nodeSchemas, t, tExists],
  );

  /** An event type this version does not know keeps its raw name. */
  const logTypeName = useCallback(
    (type: string) => (tExists(`logTypes.${type}`) ? t(`logTypes.${type}`) : type),
    [t, tExists],
  );

  const allLogs = useMemo(() => newestUniqueLogs([...recordedLogs, ...sseLogs]), [recordedLogs, sseLogs]);
  const shownLogs = useMemo(
    () => (shownFlowIds ? allLogs.filter((log) => shownFlowIds.includes(log.flowId)) : allLogs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allLogs, shownFlowIds?.join(',')],
  );
  // Entries of the other flows are titled by the nodes of those flows.
  const otherFlowIds = useMemo(
    () => [...new Set(shownLogs.map((log) => log.flowId))].filter((flowId) => flowId !== owner.flowId).sort(),
    [shownLogs, owner.flowId],
  );
  const nodesOfOtherFlows = useNodesOfFlows(owner, otherFlowIds);

  // Newest first.
  const logsOrdered = useMemo(() => {
    const nodesById = new Map([
      ...nodesOfOtherFlows,
      ...(flowData?.nodes ?? []).map((node) => [node.id, node] as const),
    ]);
    return shownLogs
      .slice()
      .reverse()
      .map((log) => {
        const nodeOfLog = log.nodeId ? nodesById.get(log.nodeId) : undefined;
        return {
          ...log,
          node: nodeOfLog,
          title: `${nodeTitle(nodeOfLog)} -> ${logTypeName(log.type)}`,
        };
      });
  }, [flowData, shownLogs, nodesOfOtherFlows, nodeTitle, logTypeName]);

  const logsByRunId = useMemo(() => {
    const byRun = new Map<string, typeof logsOrdered>();
    for (const log of logsOrdered) {
      const logsOfRun = byRun.get(log.flowRunId);
      if (logsOfRun) logsOfRun.push(log);
      else byRun.set(log.flowRunId, [log]);
    }
    return [...byRun.entries()];
  }, [logsOrdered]);

  const formatDateTime = useDateTimeFormatter({
    showSeconds: true,
  });

  const runHeader = useCallback(
    (logsOfRun: typeof logsOrdered) => {
      return {
        title: nodeTitle(triggerNodeOfRun(logsOfRun)),
        subtitle: formatDateTime(logsOfRun[logsOfRun.length - 1]?.createdAt),
      };
    },
    [nodeTitle, formatDateTime],
  );

  const emptyMessage = isPausedForInactivity
    ? t('recording.paused')
    : isRecording
      ? t('recording.waiting')
      : t('recording.starting');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-row flex-wrap items-center gap-2">
        {isRecording ? (
          <Chip color="danger" variant="soft" data-cy="flow-log-recording-chip">
            <CircleDotIcon aria-hidden className="w-4 h-4" />
            {t('recording.on')}
          </Chip>
        ) : (
          <Chip variant="soft" data-cy="flow-log-not-recording-chip">
            <CircleIcon aria-hidden className="w-4 h-4" />
            {t('recording.off')}
          </Chip>
        )}
        {/* Keyed by the recording state: the chip changes width then, and an open menu would be left misplaced. */}
        <DownloadLogsMenu key={String(isRecording)} owner={owner} logs={logsOrdered} nodeTitle={nodeTitle} />
      </div>

      {hasOtherFlows && (
        <LogFlowFilter t={t} filter={filter} onChange={setFilter} flows={ownerFlows ?? []} openFlowId={owner.flowId} />
      )}

      <ToggleButton className="self-start" isSelected={props.confettiEnabled} onChange={props.onConfettiEnabledChange}>
        <PartyPopperIcon aria-hidden />
        {t('confetti')}
      </ToggleButton>

      {logsOrdered.length === 0 && <EmptyState message={emptyMessage} />}

      {logsByRunId.map(([runId, logsOfRun], index, self) => (
        <div key={`${runId}-logs`}>
          <div>
            <PageHeader {...runHeader(logsOfRun)} noMargin />

            <Accordion className="mt-2">
              {logsOfRun.map((log) => (
                <AccordionItem key={`${runId}-${log.id}`} id={`${runId}-${log.id}`}>
                  <AccordionHeading>
                    <AccordionTrigger>
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        {log.type === ResourceFlowLogType.NODE_WARNING && (
                          <TriangleAlertIcon aria-label={t('warning')} className="h-4 w-4 text-warning" />
                        )}
                        <span className="min-w-0 wrap-anywhere">{log.title}</span>
                        {/* Several flows share the list: the row says which one it belongs to. */}
                        {filter.mode !== 'this' && (
                          <span className="min-w-0 text-xs text-default-500 wrap-anywhere" data-cy="flow-log-row-flow">
                            {log.flowName}
                          </span>
                        )}
                      </span>
                    </AccordionTrigger>
                  </AccordionHeading>
                  <AccordionPanel>
                    <AccordionBody>
                      <p className="mb-2 text-sm text-default-500" data-cy="flow-log-flow">
                        {t('flow')}:{' '}
                        {filter.mode !== 'this' && log.flowId !== owner.flowId ? (
                          <Link
                            to={flowEditorPath({
                              // Every entry belongs to a flow of the owner.
                              resourceId: owner.kind === 'resource' ? owner.resourceId : null,
                              flowId: log.flowId,
                            })}
                            className="text-accent underline"
                          >
                            {log.flowName}
                          </Link>
                        ) : (
                          log.flowName
                        )}
                      </p>
                      {log.payload && (
                        <TextArea
                          readOnly
                          rows={16}
                          className="font-mono text-sm w-full"
                          value={prettyPayload(log.payload)}
                        />
                      )}
                    </AccordionBody>
                  </AccordionPanel>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
          {index < self.length - 1 && <Separator className="my-4" />}
        </div>
      ))}
    </div>
  );
}
