import { useCallback, useMemo } from 'react';
import type { NodeProps } from '@xyflow/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFlowContext } from '../context/flowContext';
import { AttraccessNode } from './index';
import { FAILURE_OUTPUT, failureEdgeNeverFires } from './failureEdgeNeverFires';
import nodesDeTranslations from './de.json';
import nodesEnTranslations from './en.json';

/**
 * The one component React Flow renders for every node type on the canvas. It reads the schema, translations and
 * validation error itself, so its identity never changes: React Flow does not warn about new node types (#002) and
 * nodes keep their state when validation errors change.
 */
export function FlowCanvasNode(props: NodeProps) {
  const { nodeSchemasByType, validationErrors, edges, updateNodeData, readOnly } = useFlowContext();
  const { t, tExists } = useTranslations({ de: nodesDeTranslations, en: nodesEnTranslations });
  const schema = props.type === undefined ? undefined : nodeSchemasByType.get(props.type);
  const { id, data } = props;

  const failureEdgeIsDead = useMemo(
    () => schema !== undefined && failureEdgeNeverFires({ schema, nodeId: id, data, edges }),
    [schema, id, data, edges],
  );
  // updateNodeData replaces the data, so keep every other field.
  const switchToFailureOutput = useCallback(
    () => updateNodeData(id, { ...data, failureBehavior: FAILURE_OUTPUT }),
    [updateNodeData, id, data],
  );

  if (!schema) {
    return null;
  }

  return (
    <AttraccessNode
      tNodeTranslations={t}
      tNodeExists={tExists}
      schema={schema}
      node={props}
      validationErrors={validationErrors[props.id]}
      // The notice offers a change to the node, so a view-only canvas leaves it out.
      onUseFailureOutput={failureEdgeIsDead && !readOnly ? switchToFailureOutput : undefined}
    />
  );
}
