import { Button, Card, Code, cn, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { Handle, NodeToolbar, Position, useNodeId, NodeProps } from '@xyflow/react';
import { Edit2Icon, EyeIcon, Trash2Icon } from 'lucide-react';
import { NodeEditor } from './editor/index';
import { ResourceFlowLogType, ResourceFlowLog, ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import { useFlowContext } from '../context/flowContext';
import { schemaSupportsOwner } from '../flowOwner';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNodePreviewRows } from './preview/index';
import {
  ConfirmableButton,
  TExists,
  TFunction,
  useTranslations,
  useTranslationState,
} from '@attraccess/plugins-frontend-ui';
import { NodeValidationError, validationMessages } from './validationMessages';
import { NodeNotice } from './NodeNotice';
import { FailureEdgeNotice } from './FailureEdgeNotice';
import { useNodeTestResult } from '../editSession/useNodeTestResult';
import { NodeTestResultChip } from '../editSession/NodeTestResultChip';
import viewDe from './editor/view/de.json';
import viewEn from './editor/view/en.json';

export interface Props {
  tNodeTranslations: TFunction;
  tNodeExists?: TExists;
  schema: ResourceFlowNodeSchemaDto;
  node?: NodeProps;
  previewMode?: boolean;
  data?: {
    forceToolbarVisible?: boolean;
    toolbarPosition?: Position;
  };
  validationErrors?: readonly NodeValidationError[];
  /** Set while the node has a Failure edge that never runs (see `failureEdgeNeverFires`); sets On failure to the failure output. */
  onUseFailureOutput?: () => void;
}
export enum ProcessingState {
  IDLE = 'idle',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export function AttraccessNode(props: Props) {
  const { schema, previewMode, tNodeTranslations: t, tNodeExists, data, validationErrors, onUseFailureOutput } = props;

  const nodeId = useNodeId();
  const language = useTranslationState((state) => state.language);

  const [processingState, setProcessingState] = useState<ProcessingState>(ProcessingState.IDLE);

  const onLiveLog = useCallback(
    (log: ResourceFlowLog) => {
      if (log.type === 'flow.completed') {
        setTimeout(() => {
          setProcessingState(ProcessingState.IDLE);
        }, 1000);
        return;
      }

      if (log.nodeId !== nodeId) {
        return;
      }

      switch (log.type) {
        case ResourceFlowLogType.NODE_PROCESSING_STARTED:
          setProcessingState(ProcessingState.PROCESSING);
          break;
        case ResourceFlowLogType.NODE_PROCESSING_COMPLETED:
          setProcessingState(ProcessingState.COMPLETED);
          break;
        case ResourceFlowLogType.NODE_PROCESSING_FAILED:
          setProcessingState(ProcessingState.FAILED);
          break;
      }
    },
    [nodeId],
  );

  const { addLiveLogReceiver, removeLiveLogReceiver, removeNode, resourceId, owner, readOnly } = useFlowContext();
  // The result of the newest test of this page marks the node until the next test.
  // Only status and time: new log entries of other nodes, or this node's data, do not re-render the node.
  const testResult = useNodeTestResult(previewMode ? null : nodeId);
  const { t: tView } = useTranslations({ en: viewEn, de: viewDe });
  const supportedByOwner = schemaSupportsOwner(schema, owner);
  const unsupportedMessageKey =
    owner.kind === 'global' ? 'nodes.unsupportedInGlobalFlow' : 'nodes.unsupportedForResourceType';

  useEffect(() => {
    if (!nodeId || previewMode) {
      return;
    }

    addLiveLogReceiver(onLiveLog);
    return () => removeLiveLogReceiver(onLiveLog);
  }, [addLiveLogReceiver, removeLiveLogReceiver, onLiveLog, nodeId, previewMode]);

  const remove = useCallback(() => {
    if (!nodeId) {
      return;
    }

    removeNode(nodeId);
  }, [removeNode, nodeId]);

  const isSelected = props.node?.selected ?? false;
  const hasValidationErrors = Boolean(validationErrors?.length);
  const validationLines = useMemo(
    () => validationMessages(validationErrors ?? [], { schema, t, language, tExists: tNodeExists }),
    [validationErrors, schema, t, language, tNodeExists],
  );

  const cardClasses = useMemo(() => {
    // `nopan` keeps a double-click for the node: React Flow marks only draggable nodes so, and on a view-only canvas
    // its double-click zoom would take the event and the dialog would not open.
    const baseClasses = 'nopan bg-surface w-64 overflow-visible';

    return cn(baseClasses, {
      'border-2 border-border': processingState === ProcessingState.IDLE && !isSelected,
      'border-2 border-accent ring-2 ring-accent/30': isSelected && processingState === ProcessingState.IDLE,
      'animate-pulse border-2 border-accent': processingState === ProcessingState.PROCESSING,
      'border-2 border-red-500': processingState === ProcessingState.FAILED,
      'border-2 border-green-500': processingState === ProcessingState.COMPLETED,
      'border-2 border-success':
        processingState === ProcessingState.IDLE && !isSelected && testResult?.status === 'completed',
      'border-2 border-danger':
        processingState === ProcessingState.IDLE && !isSelected && testResult?.status === 'failed',
      'border-2 border-accent':
        processingState === ProcessingState.IDLE && !isSelected && testResult?.status === 'stopped',
      'border-2 border-warning': hasValidationErrors,
      'opacity-60 grayscale border-dashed': !supportedByOwner,
    });
  }, [processingState, supportedByOwner, isSelected, hasValidationErrors, testResult?.status]);

  const targetHandlesWithStyles = useMemo((): { id: string; label?: string; style: React.CSSProperties }[] => {
    return schema.inputs.map((inputName, index) => {
      const totalHandles = schema.inputs.length;
      const leftPercentage = totalHandles === 1 ? 50 : (index / (totalHandles - 1)) * 100;
      return {
        id: inputName,
        label:
          tNodeExists?.('nodes.' + schema.type + '.inputs.' + inputName) !== false
            ? t('nodes.' + schema.type + '.inputs.' + inputName)
            : inputName,
        style: {
          left: `${leftPercentage}%`,
          top: 0,
          transform: 'translate(-50%, -50%)',
        },
      };
    });
  }, [schema, t, tNodeExists]);

  const sourceHandlesWithStyles = useMemo((): { id: string; label?: string; style: React.CSSProperties }[] => {
    return schema.outputs.map((outputName, index) => {
      const totalHandles = schema.outputs.length;
      const leftPercentage = totalHandles === 1 ? 50 : (index / (totalHandles - 1)) * 100;
      return {
        id: outputName,
        label:
          tNodeExists?.('nodes.' + schema.type + '.outputs.' + outputName) !== false
            ? t('nodes.' + schema.type + '.outputs.' + outputName)
            : outputName,
        style: {
          left: `${leftPercentage}%`,
          bottom: 0,
          transform: 'translate(-50%, 50%)',
        },
      };
    });
  }, [schema, t, tNodeExists]);

  const hasSettings = useMemo(() => {
    if (schema.configSchema.dynamic === true) {
      return true;
    }

    const properties = schema.configSchema.properties as Record<string, unknown> | undefined;

    if (!properties || Object.keys(properties).length === 0) {
      return false;
    }

    return true;
  }, [schema]);
  // Every node on the canvas opens its dialog, also one without settings: its Input and Output show the test data.
  const canOpen = !previewMode;

  const previewRows = useNodePreviewRows({ schema, tNodeTranslations: t, resourceId, owner });

  // Plugin-contributed node types have no entries in the static i18n JSON files.
  // Fall back to the label/description the plugin declared in its schema definition.
  const titleKey = 'nodes.' + schema.type + '.title';
  const descriptionKey = 'nodes.' + schema.type + '.description';
  const nodeTitle = tNodeExists?.(titleKey) ? t(titleKey) : (schema.label ?? schema.type);
  const nodeDescription = tNodeExists?.(descriptionKey) ? t(descriptionKey) : (schema.description ?? '');

  return (
    <NodeEditor schema={schema} tNodeTranslations={t} tNodeExists={tNodeExists}>
      {(openEditor) => (
        <div>
          <NodeToolbar isVisible={data?.forceToolbarVisible || undefined} position={data?.toolbarPosition}>
            <div className="flex flex-row gap-2">
              {canOpen && (
                // View-only, the dialog only shows the step: it is opened, not edited.
                <Button
                  isIconOnly
                  onPress={openEditor}
                  aria-label={readOnly ? tView('nodeEditorView.openStep') : t('editNode')}
                >
                  {readOnly ? <EyeIcon size={12} /> : <Edit2Icon size={12} />}
                </Button>
              )}
              {!previewMode && !readOnly && (
                <ConfirmableButton
                  label={t('deleteNode.confirm')}
                  status="error"
                  confirm={{
                    title: t('deleteNode.title'),
                    message: t('deleteNode.message', { name: nodeTitle }),
                    cancelLabel: t('deleteNode.cancel'),
                  }}
                  onConfirm={remove}
                  renderActivator={(open, { label }) => (
                    <Button variant="danger" isIconOnly onPress={open} aria-label={String(label)}>
                      <Trash2Icon size={12} />
                    </Button>
                  )}
                />
              )}
            </div>
          </NodeToolbar>
          <div className="relative">
            <Card className={cardClasses} onDoubleClick={canOpen ? openEditor : undefined}>
              <Card.Header className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center min-w-0">
                    <span className="font-bold text-sm truncate" title={nodeTitle}>
                      {nodeTitle}
                    </span>
                  </div>
                  {testResult && <NodeTestResultChip result={testResult} />}
                  {!previewMode && (
                    <Tooltip>
                      <TooltipTrigger tabIndex={0}>
                        <span
                          className={cn(
                            'w-2 h-2 rounded-full shrink-0',
                            processingState === ProcessingState.PROCESSING
                              ? 'bg-accent animate-pulse'
                              : processingState === ProcessingState.COMPLETED
                                ? 'bg-green-500'
                                : processingState === ProcessingState.FAILED
                                  ? 'bg-red-500'
                                  : 'bg-muted',
                          )}
                        />
                      </TooltipTrigger>
                      <TooltipContent>
                        {processingState === ProcessingState.PROCESSING
                          ? 'Processing'
                          : processingState === ProcessingState.COMPLETED
                            ? 'Completed'
                            : processingState === ProcessingState.FAILED
                              ? 'Failed'
                              : 'Idle'}
                      </TooltipContent>
                    </Tooltip>
                  )}
                </div>
                {(previewMode || !hasSettings) && nodeDescription && (
                  <span className="text-xs text-muted text-wrap">{nodeDescription}</span>
                )}
              </Card.Header>

              {!previewMode && previewRows.length > 0 && (
                <Card.Content className="pt-0">
                  <div className="flex flex-col gap-2">
                    {previewRows.map((row, rowIdx) => (
                      <div className="flex flex-col gap-1" key={`${rowIdx}-${row.label}`}>
                        <small className="text-muted">{row.label}</small>
                        {'entries' in row ? (
                          row.entries.length === 0 ? (
                            <Code className="text-ellipsis overflow-hidden">-</Code>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {row.entries.map((entry, idx) => (
                                <div
                                  key={idx}
                                  className="flex flex-col gap-0.5 rounded-md border border-border px-2 py-1"
                                >
                                  {entry.fields.map((field, fieldIdx) => (
                                    <div
                                      key={`${fieldIdx}-${field.label}`}
                                      className="grid grid-cols-[auto_1fr] gap-x-2 items-baseline min-w-0"
                                    >
                                      <small className="text-muted whitespace-nowrap">{field.label}</small>
                                      <Code
                                        className="text-ellipsis overflow-hidden whitespace-nowrap min-w-0"
                                        title={field.value}
                                      >
                                        {field.value}
                                      </Code>
                                    </div>
                                  ))}
                                </div>
                              ))}
                            </div>
                          )
                        ) : (
                          <Code className="text-ellipsis overflow-hidden" title={row.value}>
                            {row.value}
                          </Code>
                        )}
                      </div>
                    ))}
                  </div>
                </Card.Content>
              )}
            </Card>

            {!previewMode &&
              targetHandlesWithStyles.map(({ id: handleId, label, style }) => (
                <div key={handleId} className="absolute z-10" style={style}>
                  <Tooltip isDisabled={!label}>
                    <TooltipTrigger tabIndex={0}>
                      <Handle
                        type="target"
                        position={Position.Top}
                        className="!w-4 !h-4"
                        style={{ position: 'relative', top: 'auto', left: 'auto', transform: 'none' }}
                        id={handleId}
                      />
                    </TooltipTrigger>
                    <TooltipContent>{label}</TooltipContent>
                  </Tooltip>
                </div>
              ))}

            {!previewMode &&
              sourceHandlesWithStyles.map(({ id: handleId, label, style }) => (
                <div key={handleId} className="absolute z-10" style={style}>
                  <Tooltip isDisabled={!label}>
                    <TooltipTrigger tabIndex={0}>
                      <Handle
                        type="source"
                        position={Position.Bottom}
                        className="!w-4 !h-4"
                        style={{ position: 'relative', bottom: 'auto', left: 'auto', transform: 'none' }}
                        id={handleId}
                      />
                    </TooltipTrigger>
                    <TooltipContent>{label}</TooltipContent>
                  </Tooltip>
                </div>
              ))}
          </div>

          {!previewMode && !supportedByOwner && (
            <NodeNotice className="text-warning">{t(unsupportedMessageKey)}</NodeNotice>
          )}
          {!previewMode && onUseFailureOutput && <FailureEdgeNotice t={t} onUseFailureOutput={onUseFailureOutput} />}
          {!previewMode &&
            validationLines.map((line, index) => (
              <NodeNotice key={`${index}-${line}`} className="text-danger">
                {line}
              </NodeNotice>
            ))}
        </div>
      )}
    </NodeEditor>
  );
}
