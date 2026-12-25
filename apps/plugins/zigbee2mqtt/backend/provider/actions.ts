// An action of a device or group: one message to its `set` topic, and what proves that it happened.
import type { DeviceActionRequest, DeviceActionResult, PluginContext } from '@attraccess/plugins-backend-sdk';
import type { BridgesService, Located } from '../bridge/bridges.service';
import type { BridgeChange } from '../bridge/model';
import type { ActionBinding, Expectation } from '../mapping/model';
import { isPublishable } from '../z2m/topics';
import { modelOf, nameOfLocated } from './describe';

const refused = (reason: string): DeviceActionResult => ({ outcome: 'refused', reason });

interface Watch {
  outcome: Promise<DeviceActionResult>;
  stop(): void;
}

/** Listens before anything is sent: the report may arrive before the broker's acknowledgement. */
function watch(located: Located, expect: readonly Expectation[], timeoutMs: number): Watch {
  const { connection } = located;
  const name = nameOfLocated(located);
  let stop = (): void => undefined;
  const outcome = new Promise<DeviceActionResult>((resolve) => {
    const finish = (result: DeviceActionResult) => {
      stop();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ outcome: 'unconfirmed', reason: 'timeout' }), timeoutMs);
    const off = connection.on((change: BridgeChange) => {
      if (change.kind === 'link' && !connection.online) {
        finish({ outcome: 'unconfirmed', reason: 'bridge_offline' });
      }
      if (change.kind !== 'state' || change.retained || change.name !== name) return;
      const done = expect.some(
        ({ property, matches }) => property in change.values && matches(change.values[property]),
      );
      if (done) finish({ outcome: 'confirmed' });
    });
    stop = () => {
      clearTimeout(timer);
      off();
    };
  });
  return { outcome, stop: () => stop() };
}

function find(bridges: BridgesService, { deviceId, part, action }: DeviceActionRequest) {
  const located = bridges.locate(deviceId);
  if (!located) return refused('unknown_device');
  const binding = modelOf(located).actions.find((entry) => entry.part === part && entry.action.key === action);
  if (!binding) return refused('unknown_action');
  if (located.device?.disabled) return refused('disabled_in_zigbee2mqtt');
  return { located, binding };
}

async function send(
  located: Located,
  binding: ActionBinding,
  request: DeviceActionRequest,
  share: number,
  context: PluginContext,
): Promise<DeviceActionResult> {
  const command = binding.command(request.arguments);
  if (typeof command === 'string') return refused(command);
  const name = nameOfLocated(located);
  if (!isPublishable(name)) return refused('name_not_usable_in_a_topic');
  const confirms = binding.action.confirms && command.expect.length > 0;
  const limit = (binding.action.timeoutSeconds ?? 20) * 1000 * share;
  const watching = confirms ? watch(located, command.expect, limit) : null;
  try {
    await located.connection.publish(`${name}/set`, command.payload);
  } catch (error) {
    watching?.stop();
    context.logger.warn?.(`Zigbee2MQTT: an action was not sent: ${String(error)}`);
    return { outcome: 'unreachable', reason: 'broker_unreachable' };
  }
  return watching ? watching.outcome : { outcome: 'sent' };
}

export async function executeAction(
  bridges: BridgesService,
  context: PluginContext,
  request: DeviceActionRequest,
): Promise<DeviceActionResult> {
  const found = find(bridges, request);
  if ('outcome' in found) return found;
  if (!found.located.connection.online) return { outcome: 'unreachable', reason: 'bridge_offline' };
  return send(found.located, found.binding, request, bridges.timings.actionShare, context);
}
