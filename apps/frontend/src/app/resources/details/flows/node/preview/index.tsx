import { FLOW_NODE_PREVIEW_QUERY_KEY } from '@attraccess/plugins-frontend-sdk';
import { TFunction, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ResourceFlowNodeType, useListResourceMeters, ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import { useNodeId, useNodesData } from '@xyflow/react';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FlowOwner, flowOwnerKey, resolveFlowNodePreview } from '../../flowOwner';

export interface Props {
  tNodeTranslations: TFunction;
  schema: ResourceFlowNodeSchemaDto;
  resourceId?: number;
  /** Needed to resolve dynamic plugin previews; without it only static rows are shown. */
  owner?: FlowOwner;
}

export type PreviewNode = { data: Record<string, unknown> } | null;

export type NodePreviewEntryField = {
  label: string;
  value: string;
};

export type NodePreviewRow =
  | {
      label: string;
      value: string;
    }
  | {
      label: string;
      entries: Array<{
        title?: string;
        fields: Array<NodePreviewEntryField>;
      }>;
    };

export type NodePreviewData = Array<NodePreviewRow>;

export type PreviewBuilder = (t: TFunction, nodeData: PreviewNode) => NodePreviewData;

export function useNodePreviewRows(props: Props): NodePreviewData {
  const { tNodeTranslations: t, schema, resourceId, owner } = props;
  const locale = useTranslationState((state) => state.language);
  const nodeId = useNodeId();
  const nodeData = useNodesData(nodeId as string);
  const isMeterNode = schema.type.includes('.resource.metering.');
  const { data: meters } = useListResourceMeters({ path: { resourceId: resourceId ?? 0 } }, undefined, {
    enabled: isMeterNode && !!resourceId,
  });
  const resolvePreview = Boolean(
    nodeId &&
    nodeData &&
    owner &&
    schema.type.startsWith('plugin.') &&
    schema.configSchema.dynamic === true &&
    Array.isArray(schema.configSchema.preview),
  );
  const resolved = useQuery({
    queryKey: [...FLOW_NODE_PREVIEW_QUERY_KEY, owner ? flowOwnerKey(owner) : null, schema.type, nodeData?.data],
    queryFn: () => {
      if (!owner || !nodeData) throw new Error('A flow owner and node configuration are required');
      return resolveFlowNodePreview(owner, schema.type, nodeData.data);
    },
    enabled: resolvePreview,
    staleTime: 30_000,
    // Applied device revisions can arrive after publication and in other sessions.
    // Refresh the lightweight summary while the canvas is visible.
    refetchInterval: 60_000,
    refetchOnWindowFocus: (query) => query.state.status === 'error',
    refetchOnReconnect: (query) => query.state.status === 'error',
    retry: false,
    placeholderData: undefined,
  });

  return useMemo(() => {
    if (resolvePreview && (resolved.isError || !resolved.data)) {
      return [
        { label: t('preview.configuration'), value: t(resolved.isError ? 'preview.unavailable' : 'preview.loading') },
      ];
    }
    const rows = getNodePreviewRows(
      schema.type,
      t,
      nodeData,
      resolvePreview ? resolved.data?.configSchema : schema.configSchema,
      locale,
    );
    if (isMeterNode) {
      const meterId = nodeData?.data.meterId;
      const meter = meters?.find((candidate) => candidate.id === meterId);
      // A selected meter the loaded list does not have is no longer an active meter of the resource.
      const missing = meters && meterId != null && !meter;
      rows.unshift({
        label: t('nodes.' + schema.type + '.config.meterId.label'),
        value: meter?.name ?? (missing ? t('preview.meterMissing') : '-'),
      });
    }
    return rows;
  }, [schema, t, nodeData, resolvePreview, resolved.data, resolved.isError, locale, isMeterNode, meters]);
}

const previewBuilders: Partial<Record<ResourceFlowNodeType, PreviewBuilder>> = {
  [ResourceFlowNodeType.INPUT_BUTTON]: (t, nodeData) => {
    return [
      {
        label: t('nodes.input.button.preview.label'),
        value: nodeData?.data.label as string,
      },
    ];
  },

  [ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY]: (t, nodeData) => {
    return [
      {
        label: t('nodes.input.resource.activity.no-activity.preview.minInactivityMinutes'),
        value: nodeData?.data.minInactivityMinutes as string,
      },
    ];
  },

  [ResourceFlowNodeType.INPUT_MQTT_MESSAGE_RECEIVED]: (t, nodeData) => {
    return [
      {
        label: t('nodes.input.mqtt.message.received.preview.topic'),
        value: nodeData?.data.topic as string,
      },
    ];
  },

  [ResourceFlowNodeType.PROCESSING_WAIT]: (t, nodeData) => {
    return [
      {
        label: t('nodes.processing.wait.preview.duration'),
        value: `${nodeData?.data.duration ?? 0} ${t('nodes.processing.wait.config.unit.enum.' + (nodeData?.data.unit ?? 'seconds'))}`,
      },
    ];
  },

  [ResourceFlowNodeType.PROCESSING_MQTT_WAIT_FOR_MESSAGE]: (t, nodeData) => {
    return [
      {
        label: t('nodes.processing.mqtt.waitForMessage.preview.topic'),
        value: nodeData?.data.topic as string,
      },
      {
        label: t('nodes.processing.mqtt.waitForMessage.preview.timeoutSeconds'),
        value: String(nodeData?.data.timeoutSeconds ?? ''),
      },
    ];
  },

  [ResourceFlowNodeType.LINK_IN]: (t, nodeData) => [
    { label: t('nodes.link.in.preview.name'), value: String(nodeData?.data.name ?? '') },
  ],

  [ResourceFlowNodeType.LINK_OUT]: (t, nodeData) => {
    const data = nodeData?.data ?? {};
    if (data.mode === 'byName') {
      return [{ label: t('nodes.link.out.preview.byName'), value: String(data.name ?? '') }];
    }
    const count = Array.isArray(data.targets) ? data.targets.length : 0;
    return [
      {
        label: t('nodes.link.out.preview.targets'),
        value: count > 0 ? String(count) : t('nodes.link.out.preview.none'),
      },
    ];
  },

  [ResourceFlowNodeType.PROCESSING_ERROR]: (t, nodeData) => {
    return [
      {
        label: t('nodes.processing.error.preview.message'),
        value: nodeData?.data.message as string,
      },
    ];
  },

  [ResourceFlowNodeType.PROCESSING_IF]: (t, nodeData) => {
    return [
      {
        label: t('nodes.processing.if.preview.summary'),
        value: `${nodeData?.data.path ?? '-'} ${nodeData?.data.comparisonOperator} ${nodeData?.data.comparisonValue ?? '-'}`,
      },
    ];
  },

  [ResourceFlowNodeType.PROCESSING_SET_PAYLOAD]: (t, nodeData) => {
    const entries = (nodeData?.data.entries as Array<{ key: string; value: string }>) ?? [];
    const preview = entries
      .slice(0, 3)
      .map((e) => `${e?.key ?? ''} = ${e?.value ?? ''}`)
      .join(', ');
    return [
      {
        label: t('nodes.processing.set-payload.preview.mappings'),
        value: preview,
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_CALCULATION_SET_ADDITIONAL_ITEMS]: (t, nodeData) => {
    return [
      {
        label: t('nodes.output.resource.billing.calculation.set-additional-items.preview.position'),
        value: nodeData?.data.name as string,
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_HTTP_SEND_REQUEST]: (t, nodeData) => {
    return [
      {
        label: t('nodes.output.http.sendRequest.preview.method'),
        value: nodeData?.data.method as string,
      },
      {
        label: t('nodes.output.http.sendRequest.preview.url'),
        value: nodeData?.data.url as string,
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_MQTT_SEND_MESSAGE]: (t, nodeData) => {
    return [
      {
        label: t('nodes.output.mqtt.sendMessage.preview.topic'),
        value: nodeData?.data.topic as string,
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION]: (t, nodeData) => {
    const target = (nodeData?.data.target as string | undefined) ?? 'triggering';
    return [
      {
        label: t('nodes.output.resource.usage.end-session.preview.target'),
        value: t('nodes.output.resource.usage.end-session.config.target.enum.' + target),
      },
      ...(target === 'user'
        ? [
            {
              label: t('nodes.output.resource.usage.end-session.config.userId.label'),
              value: nodeData?.data.userId ? String(nodeData.data.userId) : '-',
            },
          ]
        : []),
      {
        label: t('nodes.output.resource.usage.end-session.preview.notes'),
        value: nodeData?.data.notes as string,
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT]: (t, nodeData) => {
    return [
      {
        label: t('nodes.output.resource.health.heartbeat.preview.identifier'),
        value: (nodeData?.data.identifier as string) || '-',
      },
      {
        label: t('nodes.output.resource.health.heartbeat.preview.timeoutSeconds'),
        value: String(nodeData?.data.timeoutSeconds ?? ''),
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET]: (t, nodeData) => {
    return [
      {
        label: t('nodes.output.resource.health.set.preview.identifier'),
        value: (nodeData?.data.identifier as string) || '-',
      },
      {
        label: t('nodes.output.resource.health.set.preview.status'),
        value: (nodeData?.data.status as string) ?? '',
      },
    ];
  },

  [ResourceFlowNodeType.INPUT_VARIABLE_CHANGED]: (t, nodeData) => {
    const watches = (nodeData?.data.watches as Array<{ key: string; scope: string }>) ?? [];
    const keyLabel = t('nodes.input.variable.changed.config.watches.items.key.label');
    const scopeLabel = t('nodes.input.variable.changed.config.watches.items.scope.label');
    const rows: NodePreviewData = [
      {
        label: t('nodes.input.variable.changed.preview.watches'),
        entries: watches.map((w) => ({
          fields: [
            { label: keyLabel, value: w?.key ?? '-' },
            {
              label: scopeLabel,
              value: w?.scope ? t('nodes.input.variable.changed.config.watches.items.scope.enum.' + w.scope) : '-',
            },
          ],
        })),
      },
    ];
    const sourceValue = nodeData?.data.source as string | undefined;
    if (sourceValue) {
      rows.push({
        label: t('nodes.input.variable.changed.preview.source'),
        value: t('nodes.input.variable.changed.config.source.enum.' + sourceValue),
      });
    }
    return rows;
  },

  [ResourceFlowNodeType.PROCESSING_VARIABLES_SET]: (t, nodeData) => {
    const variables = (nodeData?.data.variables as Array<{ key: string; value: string; scope: string }>) ?? [];
    const keyLabel = t('nodes.processing.variables.set.config.variables.items.key.label');
    const valueLabel = t('nodes.processing.variables.set.config.variables.items.value.label');
    const scopeLabel = t('nodes.processing.variables.set.config.variables.items.scope.label');
    return [
      {
        label: t('nodes.processing.variables.set.preview.assignments'),
        entries: variables.map((v) => ({
          fields: [
            { label: keyLabel, value: v?.key ?? '-' },
            { label: valueLabel, value: v?.value ?? '-' },
            {
              label: scopeLabel,
              value: v?.scope ? t('nodes.processing.variables.set.config.variables.items.scope.enum.' + v.scope) : '-',
            },
          ],
        })),
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_RESOURCE_METERING_READY]: (t, nodeData) => {
    const baseline = nodeData?.data.baselineValue as string | undefined;
    return [
      ...(baseline
        ? [
            {
              label: t('nodes.output.resource.metering.ready.preview.baselineValue'),
              value: baseline,
            },
          ]
        : []),
      {
        label: t('nodes.output.resource.metering.ready.preview.source'),
        value: (nodeData?.data.source as string) || '-',
      },
    ];
  },

  [ResourceFlowNodeType.OUTPUT_RESOURCE_METERING_REPORT]: (t, nodeData) => {
    return [
      {
        label: t('nodes.output.resource.metering.report.preview.value'),
        value: (nodeData?.data.value as string) || '-',
      },
      {
        label: t('nodes.output.resource.metering.report.config.mode.label'),
        value: t('nodes.output.resource.metering.report.config.mode.enum.' + (nodeData?.data.mode ?? 'total')),
      },
    ];
  },

  [ResourceFlowNodeType.PROCESSING_VARIABLES_GET]: (t, nodeData) => {
    const variables = (nodeData?.data.variables as Array<{ key: string; scope: string; payloadPath: string }>) ?? [];
    const keyLabel = t('nodes.processing.variables.get.config.variables.items.key.label');
    const pathLabel = t('nodes.processing.variables.get.config.variables.items.payloadPath.label');
    const scopeLabel = t('nodes.processing.variables.get.config.variables.items.scope.label');
    return [
      {
        label: t('nodes.processing.variables.get.preview.reads'),
        entries: variables.map((v) => ({
          fields: [
            { label: keyLabel, value: v?.key ?? '-' },
            { label: pathLabel, value: v?.payloadPath ?? '-' },
            {
              label: scopeLabel,
              value: v?.scope ? t('nodes.processing.variables.get.config.variables.items.scope.enum.' + v.scope) : '-',
            },
          ],
        })),
      },
    ];
  },
};

export function getNodePreviewRows(
  type: string,
  t: TFunction,
  nodeData: PreviewNode,
  configSchema?: Record<string, unknown>,
  locale = 'en',
): NodePreviewData {
  if (type.startsWith('plugin.') && Array.isArray(configSchema?.preview)) {
    return configSchema.preview
      .filter(
        (row): row is { label: string; value: string } =>
          !!row &&
          typeof row === 'object' &&
          typeof row.label === 'string' &&
          !!row.label.trim() &&
          typeof row.value === 'string',
      )
      .slice(0, 4)
      .map((row) => {
        const translations = (row as { translations?: Record<string, unknown> }).translations;
        const translated = translations?.[locale] ?? translations?.[locale.split('-')[0]];
        if (translated && typeof translated === 'object') {
          const { label, value } = translated as { label?: unknown; value?: unknown };
          if (typeof label === 'string' && label.trim() && typeof value === 'string') return { label, value };
        }
        return { label: row.label, value: row.value };
      });
  }
  if (!Object.hasOwn(previewBuilders, type)) return [];
  return previewBuilders[type as ResourceFlowNodeType](t, nodeData);
}
