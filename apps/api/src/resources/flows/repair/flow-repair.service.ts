import type { FlowRepairProblem, StoppedFlowRecord } from '@attraccess/application-models';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AuditActor } from '../../../audit/recorder/audit-event';
import { within } from '../../../devices/model/deadline';
import { DeviceProviderRegistry } from '../../../devices/provider-registry.service';
import { EncryptionService } from '../../../encryption/encryption.service';
import { redactFlowData, type AuditCanvas } from '../flow-audit';
import { FLOW_GRAPH_STORE, type FlowGraphStore, type FlowOwnerRef } from '../flow-graph.port';
import { NamedFlowsService } from '../named-flows.service';
import { ResourceFlowsService } from '../resource-flows.service';
import { deviceEntry, type DeviceEntry } from './device-catalogue';
import { textsOf } from './data-texts';
import { nodeCatalogue } from './node-catalogue';
import { repairPrompt } from './repair-prompt';

/** How long a provider may take to list its devices for a prompt. */
const LIST_MS = 5_000;
/** More devices make the prompt too long for the usual chats. */
const MAX_DEVICES = 100;

export interface FlowRepair {
  stoppedAt: string;
  document: string;
  problems: FlowRepairProblem[];
}

const formatted = (value: unknown) => JSON.stringify(value, null, 2);

/** The text with every login masked; also for a text that is no JSON. */
function maskedDocument(text: string): string {
  try {
    return formatted(redactFlowData(JSON.parse(text)));
  } catch {
    return redactFlowData(text) as string;
  }
}

/** Shows what the update could not convert, and helps to write it anew. */
@Injectable()
export class FlowRepairService {
  constructor(
    private readonly flows: NamedFlowsService,
    private readonly rules: ResourceFlowsService,
    @Inject(FLOW_GRAPH_STORE) private readonly graph: FlowGraphStore,
    private readonly encryption: EncryptionService,
    private readonly devices: DeviceProviderRegistry,
  ) {}

  private async stopped(owner: FlowOwnerRef, flowId: number): Promise<StoppedFlowRecord> {
    await this.flows.get(owner, flowId);
    const stopped = await this.graph.findStopped(flowId);
    if (!stopped) throw new NotFoundException(`Flow with ID ${flowId} is not stopped`);
    return stopped;
  }

  private canvasOf({ canvas }: StoppedFlowRecord): AuditCanvas {
    return JSON.parse(this.encryption.decrypt(canvas)) as AuditCanvas;
  }

  async get(owner: FlowOwnerRef, flowId: number): Promise<FlowRepair> {
    const stopped = await this.stopped(owner, flowId);
    const { nodes, edges } = this.canvasOf(stopped);
    return {
      stoppedAt: stopped.stoppedAt,
      // Without a version: it is not one of today's flow files.
      document: formatted({ nodes: redactFlowData(nodes), edges }),
      problems: redactFlowData(stopped.problems) as FlowRepairProblem[],
    };
  }

  /** Throws the old canvas away: the flow is empty after it and can be built anew. */
  async discard(owner: FlowOwnerRef, flowId: number, actor: AuditActor): Promise<void> {
    const stopped = await this.stopped(owner, flowId);
    await this.flows.discardStopped(owner, flowId, this.canvasOf(stopped), actor);
  }

  async prompt(
    owner: FlowOwnerRef,
    request: { document: string; problems: FlowRepairProblem[]; description?: string },
  ): Promise<string> {
    const schemas = await this.rules.getNodeSchemas(owner.scope === 'resource' ? owner.resourceId : undefined);
    const { listed, omitted } = await this.deviceEntries(request.document);
    return repairPrompt({
      scope: owner.scope,
      document: maskedDocument(request.document),
      problems: redactFlowData(request.problems) as FlowRepairProblem[],
      description: request.description ?? '',
      nodes: nodeCatalogue(schemas, owner.scope),
      devices: listed,
      omittedDevices: omitted,
    });
  }

  /** The devices of every provider that answers now, those the document names first. */
  private async deviceEntries(document: string): Promise<{ listed: DeviceEntry[]; omitted: number }> {
    const lists = await Promise.all(
      this.devices.all().map(async ({ key }) => {
        const devices = await within(LIST_MS, this.devices.list(key)).catch(() => null);
        return (devices ?? []).map((device) => deviceEntry(key, device));
      }),
    );
    const named = namedTexts(document);
    const rank = ({ deviceId }: DeviceEntry) => (named.has(deviceId) ? 0 : 1);
    const all = lists.flat().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    return { listed: all.slice(0, MAX_DEVICES), omitted: Math.max(0, all.length - MAX_DEVICES) };
  }
}

function namedTexts(document: string): Set<string> {
  try {
    return new Set(textsOf(JSON.parse(document)).map(({ text }) => text));
  } catch {
    return new Set();
  }
}
