import { useCallback } from 'react';
import type { SimpleFlowGraph, SimpleFlowRemoval } from '@attraccess/application-models';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFlowNodeSchemasQuery, type FlowOwner } from '../flowOwner';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import de from './de.json';
import { describeRemoval } from './describeRemoval';
import en from './en.json';

interface Props {
  owner: FlowOwner;
  graph: SimpleFlowGraph;
  removed: SimpleFlowRemoval[];
}

/** Everything that switching to simple mode takes out of the flow. */
export function SimpleModeRemovalList({ owner, graph, removed }: Readonly<Props>) {
  const { t, tExists } = useTranslations({ en, de });
  const { t: tNode, tExists: tNodeExists } = useTranslations({ de: nodesDe, en: nodesEn });
  const { data: schemas } = useFlowNodeSchemasQuery(owner);
  const typeName = useCallback(
    (nodeType: string) => {
      const key = `nodes.${nodeType}.title`;
      if (tNodeExists(key)) return tNode(key);
      return schemas?.find((schema) => schema.type === nodeType)?.label ?? nodeType;
    },
    [schemas, tNode, tNodeExists],
  );
  const nodeName = useCallback(
    (nodeId: string) => {
      const node = graph.nodes.find(({ id }) => id === nodeId);
      if (!node) return nodeId;
      const label = typeof node.data?.['label'] === 'string' ? node.data['label'] : '';
      return label ? `${typeName(node.type)} '${label}'` : typeName(node.type);
    },
    [graph, typeName],
  );
  const settingName = useCallback(
    (setting: string) => {
      const own = `mode.removal.settings.${setting}`;
      if (tExists(own)) return t(own);
      const field = `nodes.deviceFields.${setting}`;
      return t('mode.removal.settings.other', { setting: tNodeExists(field) ? tNode(field) : setting });
    },
    [t, tExists, tNode, tNodeExists],
  );

  return (
    <ul className="list-disc space-y-1 pl-5 text-sm" data-cy="simple-mode-removals">
      {removed.map((removal, index) => (
        <li key={index}>{describeRemoval(removal, typeName, nodeName, settingName, t)}</li>
      ))}
    </ul>
  );
}
