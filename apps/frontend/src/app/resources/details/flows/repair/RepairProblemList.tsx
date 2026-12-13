import { Button, Card } from '@heroui/react';
import { LocateIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { FlowRepairProblemDto } from '@attraccess/react-query-client';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import { groupProblemsByNode, type ProblemGroup } from './groupProblemsByNode';
import { RepairProblemItem } from './RepairProblemItem';
import { repairProblemText } from './repairProblemText';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  problems: readonly FlowRepairProblemDto[];
  nodeName: (nodeId: string) => string | null;
  /** The node whose JSON is shown. */
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

/** What is wrong with a flow, node by node. */
export function RepairProblemList({ problems, nodeName, selectedNodeId, onSelectNode }: Readonly<Props>) {
  const { t, tExists } = useFlowRepairTranslations();
  const { t: tNode, tExists: tNodeExists } = useTranslations({ en: nodesEn, de: nodesDe });
  const nodeTypeName = (type: string) => {
    if (tNodeExists(`nodes.${type}.title`)) return tNode(`nodes.${type}.title`);
    return tExists(`replacedNodes.${type}`) ? t(`replacedNodes.${type}`) : type;
  };

  const headingOf = ({ nodeId, nodeName: name, nodeType }: ProblemGroup) => {
    if (nodeId === null) return t('problems.general');
    return [name, nodeType && nodeTypeName(nodeType)].filter(Boolean).join(' · ') || nodeId;
  };

  return (
    <section className="flex flex-col gap-2" aria-label={t('problems.title')}>
      <h2 className="text-lg font-semibold">{t('problems.title')}</h2>
      {problems.length === 0 && <p className="text-sm text-muted">{t('problems.none')}</p>}
      {groupProblemsByNode(problems).map((group) => (
        <Card key={group.nodeId ?? 'flow'} data-cy="flow-repair-node" data-node-id={group.nodeId ?? undefined}>
          <Card.Header className="flex flex-row flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <Card.Title className="wrap-anywhere">{headingOf(group)}</Card.Title>
              {group.nodeId !== null && (
                <Card.Description className="wrap-anywhere">{t('problems.id', { id: group.nodeId })}</Card.Description>
              )}
            </div>
            {group.nodeId !== null && (
              <Button
                size="sm"
                variant={selectedNodeId === group.nodeId ? 'primary' : 'secondary'}
                aria-pressed={selectedNodeId === group.nodeId}
                aria-label={`${t('problems.showInJson')}: ${headingOf(group)}`}
                onPress={() => onSelectNode(group.nodeId as string)}
              >
                <LocateIcon size={14} />
                {t('problems.showInJson')}
              </Button>
            )}
          </Card.Header>
          <Card.Content>
            <ul className="flex flex-col gap-3">
              {group.problems.map((problem, index) => (
                <RepairProblemItem
                  key={`${problem.code}-${problem.field}-${index}`}
                  problem={problem}
                  text={repairProblemText(problem, { t, nodeTypeName, nodeName })}
                />
              ))}
            </ul>
          </Card.Content>
        </Card>
      ))}
    </section>
  );
}
