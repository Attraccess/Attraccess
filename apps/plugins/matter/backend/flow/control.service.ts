// The `plugin.matter.control` flow node (ATT-1548): sends one profile command to one or more endpoints of a device and
// continues on what the device confirmed. Device → endpoints (the commands every one of them offers) → command → its
// arguments, all generated from the profile manifest. It runs as the system: the flow's author was authorized when
// saving it. A command is never repeated: not on a retry of the run, a timeout or a restart.
import type { NodeStateSnapshot } from '@attraccess/matter-contract';
import type {
  PluginFlowFailureBehavior,
  PluginFlowFailureKind,
  PluginFlowNodeValidationError,
  PluginNodeExecutionContext,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import {
  commandProperties,
  commandRef,
  intersectAvailability,
  isProfileKey,
  localized,
  profileLabel,
  profileDefinition,
  shownArguments,
  toWireArguments,
  warningProperty,
  type ArgumentAvailability,
  type CapabilityState,
  type CommandDefinition,
  type ProfileDefinition,
} from '../../shared/profiles';

import { MatterCommandService } from '../commands/command.service';
import { CommandRefusedError } from '../commands/refusal';
import { MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { flowCommandId, flowCorrelationId } from './command-id';
import { aggregateOutcome, flowOutcomeOf, type FlowOutcome } from './outcome';

export type ControlConfig = {
  nodeId?: unknown;
  endpointIds?: unknown;
  command?: unknown;
  failureBehavior?: unknown;
  [key: string]: unknown;
};

const FAILURE_BEHAVIORS: readonly PluginFlowFailureBehavior[] = ['fail-flow', 'failure-output', 'log-and-continue'];

/**
 * A command the device offers on an endpoint, whatever its reachability or a fault now (a jammed lock): a flow is set up
 * ahead of time, and such a command is refused when the flow runs.
 */
const OFFERED_REASONS = new Set([null, 'unreachable', 'faulted']);

type EndpointCommands = {
  endpointId: number;
  title: string;
  translations: { de: { title: string } };
  commands: Map<string, CommandOffer>;
};
type CommandOffer = { profile: ProfileDefinition; command: CommandDefinition; arguments: ArgumentAvailability[] };

const text = (key: string, lang: 'en' | 'de', fallback: string) => profileLabel(key, lang) ?? fallback;

/** A device's name: its label, else its product, else its node ID. */
const titleOf = (node: { nodeId: string; nodeLabel: string | null; productName: string | null }) =>
  node.nodeLabel || node.productName || `Matter ${node.nodeId}`;

/** The node's selections, as far as they have the right shape. */
export type ControlSelection = {
  nodeId: string | null;
  endpointIds: number[];
  profile: ProfileDefinition | null;
  command: CommandDefinition | null;
};

/** One endpoint's result in the node's payload. */
type EndpointResult = {
  endpointId: number;
  commandId: string;
  outcome: FlowOutcome;
  result: string | null;
  reason: string | null;
};

/** The node's selections, as far as they have the right shape. */
export function parseSelection(config: ControlConfig): ControlSelection {
  const nodeId = typeof config.nodeId === 'string' && config.nodeId !== '' ? config.nodeId : null;
  const endpointIds = Array.isArray(config.endpointIds)
    ? [...new Set(config.endpointIds.filter((id): id is number => Number.isInteger(id) && id >= 0))]
    : [];
  const [profileKey, commandId] = typeof config.command === 'string' ? config.command.split('.') : [];
  const profile = profileKey && isProfileKey(profileKey) ? profileDefinition(profileKey) : null;
  const command = profile?.commands.find((candidate) => candidate.id === commandId) ?? null;
  return { nodeId, endpointIds, profile, command };
}

/** The commands one endpoint offers, from its matched profiles. */
function offersOf(capabilities: readonly CapabilityState[]): Map<string, CommandOffer> {
  const offers = new Map<string, CommandOffer>();
  for (const capability of capabilities) {
    if (!isProfileKey(capability.key)) continue;
    const profile = profileDefinition(capability.key);
    for (const availability of capability.commands) {
      const command = profile.commands.find((candidate) => candidate.id === availability.id);
      if (!command || !OFFERED_REASONS.has(availability.reason)) continue;
      offers.set(commandRef(profile, command), { profile, command, arguments: availability.arguments });
    }
  }
  return offers;
}

@Injectable()
export class MatterFlowControlService {
  constructor(
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(MatterEndpointStateService) private readonly states: MatterEndpointStateService,
    @Inject(MatterCommandService) private readonly commands: MatterCommandService,
  ) {}

  /**
   * The controllable endpoints of a node with what each offers; null when the sidecar cannot say now (the caller treats
   * it like a node it cannot read). The node's attributes are read once, and only endpoints with a profile that has
   * commands are looked at.
   */
  private async endpointsOf(live: LiveNode): Promise<EndpointCommands[] | null> {
    const candidates = live.node.endpoints.filter((endpoint) =>
      matchProfiles(matchInputOf(endpoint)).some((match) => match.definition.commands.length > 0),
    );
    if (candidates.length === 0) return [];
    try {
      const snapshot = await this.states.snapshot(live);
      return await this.endpointCommands(live, candidates, snapshot);
    } catch {
      return null;
    }
  }

  private async endpointCommands(
    live: LiveNode,
    endpoints: LiveNode['node']['endpoints'],
    snapshot: NodeStateSnapshot,
  ): Promise<EndpointCommands[]> {
    const result: EndpointCommands[] = [];
    for (const endpoint of endpoints) {
      const view = await this.states.readLive(live, endpoint.endpointId, snapshot);
      const commands = offersOf(view.capabilities);
      if (commands.size === 0) continue;
      const primary = view.capabilities.find((capability) => capability.commands.length > 0);
      // The device's own label, else what the part is, in each language.
      const kind = (lang: 'en' | 'de') =>
        endpoint.label || (primary ? text(primary.labelKey, lang, primary.key) : lang === 'de' ? 'Teil' : 'Part');
      result.push({
        endpointId: endpoint.endpointId,
        title: `${kind('en')} (${endpoint.endpointId})`,
        translations: { de: { title: `${kind('de')} (${endpoint.endpointId})` } },
        commands,
      });
    }
    return result;
  }

  /** The node's config schema for what is selected so far (`dynamic`, refreshed on every selection). */
  async schema(config: ControlConfig, purpose: 'editor' | 'preview' | undefined): Promise<Record<string, unknown>> {
    const selection = parseSelection(config);
    const properties: Record<string, unknown> = {};
    const required = ['nodeId', 'endpointIds', 'command'];
    // The canvas needs the chosen device's name only: one node, not the whole list.
    if (purpose === 'preview') {
      const live = selection.nodeId ? await this.reads.node(selection.nodeId).catch(() => null) : null;
      const name = live ? titleOf(live.node) : selection.nodeId;
      return { dynamic: true, type: 'object', properties: {}, preview: this.preview(name, selection) };
    }
    let unavailable = false;
    let nodes: { nodeId: string; title: string }[] = [];
    try {
      nodes = (await this.reads.list()).nodes.map((node) => ({
        nodeId: node.nodeId,
        title: titleOf({ nodeId: node.nodeId, nodeLabel: node.nodeLabel, productName: node.identity.productName }),
      }));
    } catch {
      unavailable = true;
    }
    const deviceName = nodes.find((node) => node.nodeId === selection.nodeId)?.title ?? selection.nodeId;
    const preview = this.preview(deviceName, selection);

    properties.nodeId = {
      type: 'string',
      title: 'Device',
      translations: { de: { title: 'Gerät' } },
      oneOf: nodes.map((node) => ({ const: node.nodeId, title: node.title })),
      refreshesSchema: true,
      ...(unavailable
        ? {
            description: 'The Matter sidecar is not reachable: devices cannot be listed now.',
            translations: {
              de: {
                title: 'Gerät',
                description: 'Der Matter-Sidecar ist nicht erreichbar: Geräte können gerade nicht aufgelistet werden.',
              },
            },
          }
        : {}),
    };
    const live = selection.nodeId && !unavailable ? await this.reads.node(selection.nodeId).catch(() => null) : null;
    const read = live ? await this.endpointsOf(live) : null;
    const endpoints = read ?? [];
    if (read) {
      properties.endpointIds = {
        type: 'array',
        title: 'Parts',
        description:
          'The parts of the device to control. Every one gets the command; the node continues on the worst result.',
        translations: {
          de: {
            title: 'Teile',
            description:
              'Die Teile des Geräts, die gesteuert werden. Jedes erhält den Befehl; der Knoten folgt dem schlechtesten Ergebnis.',
          },
        },
        ...(endpoints.length === 0
          ? {
              description: 'This device has no part that takes commands.',
              translations: {
                de: { title: 'Teile', description: 'Dieses Gerät hat kein Teil, das Befehle annimmt.' },
              },
            }
          : {}),
        minItems: 1,
        uniqueItems: true,
        items: {
          type: 'integer',
          title: 'Part',
          translations: { de: { title: 'Teil' } },
          oneOf: endpoints.map(({ endpointId, title, translations }) => ({ const: endpointId, title, translations })),
        },
        ...(endpoints.length === 1 ? { default: [endpoints[0].endpointId] } : {}),
        refreshesSchema: true,
      };
    }
    // The editor fills in a lone part from the default without asking for the schema again: count it as chosen, so
    // its commands show at once.
    const endpointIds =
      selection.endpointIds.length === 0 && endpoints.length === 1 ? [endpoints[0].endpointId] : selection.endpointIds;
    const chosen = endpoints.filter((entry) => endpointIds.includes(entry.endpointId));
    if (chosen.length > 0) {
      const shared = [...chosen[0].commands.entries()].filter(([ref]) =>
        chosen.every((entry) => entry.commands.has(ref)),
      );
      properties.command = {
        type: 'string',
        title: 'Command',
        translations: { de: { title: 'Befehl' } },
        oneOf: shared.map(([ref, offer]) => {
          const profileText = localized(offer.profile.labelKey);
          const commandText = localized(offer.command.labelKey);
          return {
            const: ref,
            title: `${profileText.title}: ${commandText.title}`,
            translations: {
              de: { title: `${profileText.translations.de.title}: ${commandText.translations.de.title}` },
            },
          };
        }),
        refreshesSchema: true,
      };
      const ref = selection.profile && selection.command ? commandRef(selection.profile, selection.command) : null;
      if (ref && shared.some(([candidate]) => candidate === ref)) {
        const offers = chosen.map((entry) => entry.commands.get(ref) as CommandOffer);
        const availability = new Map(
          (selection.command?.args ?? []).map((argument) => [
            argument.name,
            intersectAvailability(
              offers.flatMap((offer) => offer.arguments.filter((entry) => entry.name === argument.name)),
            ),
          ]),
        );
        const fields = commandProperties(selection.command as CommandDefinition, availability);
        Object.assign(properties, fields.properties);
        required.push(...fields.required);
        if (selection.profile?.warning) properties.warning = warningProperty(selection.profile.warning);
      }
    }
    properties.failureBehavior = {
      type: 'string',
      title: 'On failure',
      translations: { de: { title: 'Bei Fehler' } },
      oneOf: [
        { const: 'fail-flow', title: 'Fail flow', translations: { de: { title: 'Flow abbrechen' } } },
        {
          const: 'failure-output',
          title: 'Use failure output',
          translations: { de: { title: 'Fehlerausgang nutzen' } },
        },
        {
          const: 'log-and-continue',
          title: 'Log and continue',
          translations: { de: { title: 'Protokollieren und weiter' } },
        },
      ],
      default: 'fail-flow',
    };
    return { dynamic: true, type: 'object', properties, required, preview };
  }

  private preview(deviceName: string | null, selection: ControlSelection) {
    const none = { en: 'Not selected', de: 'Nicht ausgewählt' };
    const command =
      selection.profile && selection.command
        ? {
            en: `${text(selection.profile.labelKey, 'en', selection.profile.key)}: ${text(selection.command.labelKey, 'en', selection.command.id)}`,
            de: `${text(selection.profile.labelKey, 'de', selection.profile.key)}: ${text(selection.command.labelKey, 'de', selection.command.id)}`,
          }
        : none;
    const parts = selection.endpointIds.length > 0 ? selection.endpointIds.join(', ') : null;
    return [
      {
        label: 'Device',
        value: deviceName ?? none.en,
        translations: { de: { label: 'Gerät', value: deviceName ?? none.de } },
      },
      { label: 'Parts', value: parts ?? none.en, translations: { de: { label: 'Teile', value: parts ?? none.de } } },
      { label: 'Command', value: command.en, translations: { de: { label: 'Befehl', value: command.de } } },
    ];
  }

  /**
   * A node without a device, part or command is invalid. When the sidecar can be asked, so is one whose device or part
   * is gone or no longer offers the command; while it cannot, the saved choice stands.
   */
  async validateConfig(config: ControlConfig): Promise<PluginFlowNodeValidationError[]> {
    const selection = parseSelection(config);
    const errors: PluginFlowNodeValidationError[] = [];
    if (!selection.nodeId) errors.push({ field: 'nodeId', message: 'Select a Matter device.' });
    if (selection.endpointIds.length === 0) errors.push({ field: 'endpointIds', message: 'Select at least one part.' });
    if (!selection.command) errors.push({ field: 'command', message: 'Select a command.' });
    if (
      config.failureBehavior !== undefined &&
      !FAILURE_BEHAVIORS.includes(config.failureBehavior as PluginFlowFailureBehavior)
    ) {
      errors.push({ field: 'failureBehavior', message: 'Select what happens on a failure.' });
    }
    if (errors.length > 0 || !selection.nodeId) return errors;
    let live: LiveNode;
    try {
      live = await this.reads.node(selection.nodeId);
    } catch (error) {
      const status = (error as { getStatus?: () => number }).getStatus?.();
      return status === 404 ? [{ field: 'nodeId', message: 'The Matter device is no longer in the fabric.' }] : [];
    }
    const endpoints = await this.endpointsOf(live);
    // The sidecar cannot say what the device offers now: the saved choice stands, as when the node cannot be read.
    if (endpoints === null) return [];
    const ref = commandRef(selection.profile as ProfileDefinition, selection.command as CommandDefinition);
    for (const endpointId of selection.endpointIds) {
      const entry = endpoints.find((candidate) => candidate.endpointId === endpointId);
      if (!entry) errors.push({ field: 'endpointIds', message: `Part ${endpointId} of the device no longer exists.` });
      else if (!entry.commands.has(ref)) {
        errors.push({ field: 'command', message: `Part ${endpointId} does not offer this command.` });
      }
    }
    return errors;
  }

  failureBehavior(config: ControlConfig): PluginFlowFailureBehavior {
    return FAILURE_BEHAVIORS.includes(config.failureBehavior as PluginFlowFailureBehavior)
      ? (config.failureBehavior as PluginFlowFailureBehavior)
      : 'fail-flow';
  }

  /** A refusal never fails the node (it is the `refused` output): what fails it is a node that is not configured. */
  failureKind(_error: unknown): PluginFlowFailureKind {
    return 'node-failure';
  }

  /** Sends the command to every selected part in parallel and continues on the worst outcome (D3). */
  async execute(
    node: { id: string; data: Record<string, unknown> },
    input: object,
    context: Pick<PluginNodeExecutionContext, 'flowRunId'>,
  ): Promise<{ payload: object; outputHandle: FlowOutcome }> {
    const selection = parseSelection(node.data);
    if (!selection.nodeId || !selection.profile || !selection.command || selection.endpointIds.length === 0) {
      throw new Error('The Matter control node is not configured.');
    }
    const { nodeId, profile, command } = selection;
    const args = toWireArguments(command, shownArguments(node.data));
    // Every endpoint of one run shares one correlation ID, derived from the run.
    const correlationId = flowCorrelationId(context.flowRunId);
    const send = async (endpointId: number, commandId: string): Promise<EndpointResult> => {
      try {
        const sent = await this.commands.execute({
          commandId,
          nodeId,
          endpointId,
          profileKey: profile.key,
          profileCommandId: command.id,
          args,
          confirmed: true,
          origin: 'flow',
          actor: null,
          correlationId,
          ...(context.flowRunId ? { flow: { runId: context.flowRunId, nodeId: node.id } } : {}),
        });
        const view =
          sent.result === null
            ? await this.commands.settled(commandId, this.commands.settleBudgetMs(profile.commandTimeoutMs))
            : sent;
        return { endpointId, commandId, outcome: flowOutcomeOf(view), result: view?.result ?? null, reason: null };
      } catch (error) {
        if (!(error instanceof CommandRefusedError)) throw error;
        return { endpointId, commandId, outcome: 'refused', result: null, reason: error.reason };
      }
    };
    const commandIds = selection.endpointIds.map((endpointId) => flowCommandId(context.flowRunId, node.id, endpointId));
    const settled = await Promise.allSettled(
      selection.endpointIds.map((endpointId, index) => send(endpointId, commandIds[index])),
    );
    const results = settled.map((entry, index): EndpointResult => {
      if (entry.status === 'fulfilled') return entry.value;
      // An unexpected error of one endpoint keeps the others' outcomes. A command never remembered was never sent: it
      // is refused. One remembered may have been sent: its own result, uncertain while it has none.
      const view = this.commands.get(commandIds[index]);
      return {
        endpointId: selection.endpointIds[index],
        commandId: commandIds[index],
        outcome: view === null ? 'refused' : flowOutcomeOf(view),
        result: view?.result ?? null,
        reason: 'unexpected_error',
      };
    });
    const outcome = aggregateOutcome(results.map((result) => result.outcome));
    return {
      payload: { ...input, matter: { outcome, command: commandRef(profile, command), nodeId, endpoints: results } },
      outputHandle: outcome,
    };
  }
}
