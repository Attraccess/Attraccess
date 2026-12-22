import React, { useCallback, useMemo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, useReactFlow, type EdgeProps } from '@xyflow/react';
import { Button } from '@heroui/react';
import { Trash2Icon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFlowContext } from './context/flowContext';
import de from './de.json';
import en from './en.json';

export function EdgeWithDeleteButton(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style = {},
    markerEnd,
    selected,
  } = props;

  const [edgePath, labelX, labelY] = useMemo(
    () =>
      getBezierPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
      }),
    [sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition],
  );

  const { t } = useTranslations({ en, de });
  const { setEdges } = useReactFlow();
  const { readOnly } = useFlowContext();
  const removeEdge = useCallback(() => {
    if (!selected) {
      return;
    }

    setEdges((edges) => edges.filter((edge) => edge.id !== id));
  }, [id, selected, setEdges]);

  return (
    <>
      <BaseEdge path={edgePath} markerEnd={markerEnd} style={style} />
      <EdgeLabelRenderer>
        {selected && !readOnly && (
          <Button
            className="nopan nodrag"
            style={{
              // Above every node card and its notices: React Flow raises selected nodes to 1000 and up.
              position: 'absolute',
              zIndex: 2000,
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            onPress={removeEdge}
            isIconOnly
            aria-label={t('edge.remove')}
          >
            <Trash2Icon />
          </Button>
        )}
      </EdgeLabelRenderer>
    </>
  );
}
