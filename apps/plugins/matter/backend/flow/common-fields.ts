// What every Matter flow node's settings share: the device list, the names of devices, and what happens on a failure.
import type { PluginFlowFailureBehavior, PluginFlowNodePreviewRow } from '@attraccess/plugins-backend-sdk';
import { HttpException } from '@nestjs/common';
import type { MatterDeviceReadService } from '../devices/live.service';

/** A text in both languages. */
export type Text = { en: string; de: string };

export const titled = (text: Text) => ({ title: text.en, translations: { de: { title: text.de } } });
export const described = (title: Text, description: Text) => ({
  title: title.en,
  description: description.en,
  translations: { de: { title: title.de, description: description.de } },
});

export const NOT_SELECTED: Text = { en: 'Not selected', de: 'Nicht ausgewählt' };
export const DEVICE: Text = { en: 'Device', de: 'Gerät' };

export const previewRow = (label: Text, value: Text): PluginFlowNodePreviewRow => ({
  label: label.en,
  value: value.en,
  translations: { de: { label: label.de, value: value.de } },
});

export const sameText = (value: string): Text => ({ en: value, de: value });

/** A device's name: its label, else its product, else its node ID. */
export const titleOf = (node: { nodeId: string; nodeLabel?: string | null; productName?: string | null }) =>
  node.nodeLabel || node.productName || `Matter ${node.nodeId}`;

export type DeviceChoices = { nodes: { nodeId: string; title: string }[]; unavailable: boolean };

/** Every device in the fabric by name; `unavailable` when the sidecar cannot list them now. */
export async function deviceChoices(reads: Pick<MatterDeviceReadService, 'list'>): Promise<DeviceChoices> {
  try {
    const nodes = (await reads.list()).nodes.map((node) => ({
      nodeId: node.nodeId,
      title: titleOf({ nodeId: node.nodeId, nodeLabel: node.nodeLabel, productName: node.identity.productName }),
    }));
    return { nodes, unavailable: false };
  } catch {
    return { nodes: [], unavailable: true };
  }
}

export const deviceProperty = ({ nodes, unavailable }: DeviceChoices): Record<string, unknown> => ({
  type: 'string',
  oneOf: nodes.map((node) => ({ const: node.nodeId, title: node.title })),
  refreshesSchema: true,
  ...(unavailable
    ? described(DEVICE, {
        en: 'The Matter sidecar is not reachable: devices cannot be listed now.',
        de: 'Der Matter-Sidecar ist nicht erreichbar: Geräte können gerade nicht aufgelistet werden.',
      })
    : titled(DEVICE)),
});

const FAILURE_BEHAVIORS: readonly PluginFlowFailureBehavior[] = ['fail-flow', 'failure-output', 'log-and-continue'];

export const isFailureBehavior = (value: unknown): value is PluginFlowFailureBehavior =>
  FAILURE_BEHAVIORS.includes(value as PluginFlowFailureBehavior);

export const failureBehaviorOf = (config: { failureBehavior?: unknown }): PluginFlowFailureBehavior =>
  isFailureBehavior(config.failureBehavior) ? config.failureBehavior : 'fail-flow';

export const failureBehaviorError = (config: { failureBehavior?: unknown }) =>
  config.failureBehavior === undefined || isFailureBehavior(config.failureBehavior)
    ? []
    : [{ field: 'failureBehavior', message: 'Select what happens on a failure.' }];

export const failureBehaviorProperty = (): Record<string, unknown> => ({
  type: 'string',
  ...titled({ en: 'On failure', de: 'Bei Fehler' }),
  oneOf: [
    { const: 'fail-flow', ...titled({ en: 'Fail flow', de: 'Flow abbrechen' }) },
    { const: 'failure-output', ...titled({ en: 'Use failure output', de: 'Fehlerausgang nutzen' }) },
    { const: 'log-and-continue', ...titled({ en: 'Log and continue', de: 'Protokollieren und weiter' }) },
  ],
  default: 'fail-flow',
});

export const DEVICE_GONE = 'The Matter device is no longer in the fabric.';

/** Whether a live read failed because the node is not in the fabric, rather than because nobody could say. */
export const isGone = (error: unknown): boolean => (error as { getStatus?: () => number }).getStatus?.() === 404;

/** The same, or the whole fabric is gone, and every device with it. */
export const hasLeft = (error: unknown): boolean =>
  isGone(error) ||
  (error instanceof HttpException && (error.getResponse() as { code?: string }).code === 'fabric_absent');
