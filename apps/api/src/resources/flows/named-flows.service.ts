import {
  type FlowCanvasInput,
  type FlowEditorMode,
  FlowRecord,
  ResourceType,
  type StoppedFlowRecord,
  fitsSimpleFlow,
} from '@attraccess/application-models';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ResourceFlowResponseDto, ResourceFlowSaveDto } from './dto/index';
import {
  FLOW_GRAPH_STORE,
  FlowCanvas,
  FlowCanvasIdConflictError,
  FlowGraphStore,
  FlowOwnerRef,
  FlowSummary,
  ReplaceCanvasOptions,
} from './flow-graph.port';
import { FLOW_RESOURCE_DIRECTORY, FlowResourceDirectory } from './flow-resource-directory.port';
import { AUDIT_RECORDER, AuditActor, AuditEvent, AuditRecorder } from '../../audit/recorder/audit-event';
import { fitAuditText, fitAuditTexts } from '../../audit/policies/projection';
import { type AuditCanvas, FLOW_NAME_BYTES, canvasDetails, canvasSaveDetails, diffCanvas } from './flow-audit';
import { ResourceNotFoundException } from '../../exceptions/resource.notFound.exception';
import { FlowDefinitionsChangedEvent } from './events/flow-definitions-changed.event';
import { ResourceFlowChangedEvent } from './events/resource-flow-changed.event';
import { ResourceFlowNodeSchemaDto } from './dto/resource-flow-node-schemas-response.dto';
import { LinkReceiverDto } from './dto/link-receiver.dto';
import { EncryptionService } from '../../encryption/encryption.service';
import { FlowSaveRefusal } from './flow-save-refusal';
import { stoppedCanvas } from './repair/stopped-canvas';
import { ResourceFlowResponse, ResourceFlowsService, ValidationError } from './resource-flows.service';
import { FlowEditSessionService } from './edit-session/flow-edit-session.service';

export const GLOBAL_FLOWS: FlowOwnerRef = { scope: 'global' };
export const flowsOfResource = (resourceId: number): FlowOwnerRef => ({ scope: 'resource', resourceId });

export interface NewFlow {
  name: string;
  description?: string | null;
  enabled?: boolean;
}

export type FlowChanges = Partial<NewFlow> & { editorMode?: FlowEditorMode };

type FlowAuditStep = 'created' | 'updated' | 'deleted' | 'canvas';

/** Global flow events are about the flow itself, resource flow events about the resource that owns it. */
const AUDIT_ACTIONS = {
  global: {
    created: 'flow.created',
    updated: 'flow.updated',
    deleted: 'flow.deleted',
    canvas: 'flow.canvas_updated',
  },
  resource: {
    created: 'resource_flow.created',
    updated: 'resource_flow.details_updated',
    deleted: 'resource_flow.deleted',
    canvas: 'resource_flow.updated',
  },
} as const;

/** Trims a flow name and rejects null or blank names. */
function requireName(name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) throw new BadRequestException('name must be a non-empty string');
  return trimmed;
}

/**
 * Named flows: the flows of a resource and the global flows. Both are managed the same way; the owner decides which
 * flows are reachable, which nodes they may hold and how a change is audited. Canvas rules are in
 * {@link ResourceFlowsService}.
 */
@Injectable()
export class NamedFlowsService {
  private readonly logger = new Logger(NamedFlowsService.name);

  constructor(
    @Inject(FLOW_GRAPH_STORE) private readonly graph: FlowGraphStore,
    private readonly canvasRules: ResourceFlowsService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(FLOW_RESOURCE_DIRECTORY) private readonly resources: FlowResourceDirectory,
    private readonly eventEmitter: EventEmitter2,
    private readonly encryption: EncryptionService,
    private readonly editSessions: FlowEditSessionService,
  ) {}

  /**
   * What a flow held before a write, for its audit row: after that a stopped flow's old canvas is nowhere else. A canvas
   * that cannot be read any more does not keep anybody from repairing or deleting the flow.
   */
  private heldBefore(flowId: number, canvas: AuditCanvas, stopped: StoppedFlowRecord | null): AuditCanvas {
    if (!stopped) return canvas;
    try {
      return stoppedCanvas(this.encryption, stopped);
    } catch (error) {
      this.logger.warn(`The old canvas of flow ${flowId} cannot be read and is not in the audit log: ${error}`);
      return canvas;
    }
  }

  /** The owning resource of a resource flow; undefined for the global flows. */
  private async requireOwner(owner: FlowOwnerRef) {
    if (owner.scope !== 'resource') return undefined;
    const resource = await this.resources.find(owner.resourceId);
    if (!resource) throw new ResourceNotFoundException(owner.resourceId);
    return resource;
  }

  /** Why a flow can have no simple mode at all, or null when it can have one. */
  private simpleModeRefusal(owner: FlowOwnerRef, resource: { type: ResourceType } | undefined, flow: FlowRecord) {
    if (owner.scope === 'global') return 'Global flows are always edited on the canvas (editorMode advanced).';
    if (resource?.type !== ResourceType.Machine) {
      return 'Only flows of machines have a simple mode: doors are edited on the canvas (editorMode advanced).';
    }
    if (flow.stopped) return 'A stopped flow waits for its repair on the canvas.';
    return null;
  }

  /** A flow of a resource that is no machine (any more) is edited on the canvas, whatever it was before. */
  private withEditorMode<T extends FlowRecord>(resource: { type: ResourceType } | undefined, flow: T): T {
    return resource && resource.type !== ResourceType.Machine ? { ...flow, editorMode: 'advanced' } : flow;
  }

  public async list(owner: FlowOwnerRef): Promise<FlowSummary[]> {
    const resource = await this.requireOwner(owner);
    return (await this.graph.listFlows(owner)).map((flow) => this.withEditorMode(resource, flow));
  }

  /** Only flows of that owner: a flow of another resource or scope does not exist here. */
  public async get(owner: FlowOwnerRef, flowId: number): Promise<FlowRecord> {
    return (await this.getWithOwner(owner, flowId)).flow;
  }

  private async getWithOwner(owner: FlowOwnerRef, flowId: number) {
    const resource = await this.requireOwner(owner);
    const flow = await this.graph.findFlow(flowId, owner);
    if (!flow) throw new NotFoundException(`Flow with ID ${flowId} not found`);
    return { flow: this.withEditorMode(resource, flow), resource };
  }

  private auditEvent(
    owner: FlowOwnerRef,
    step: FlowAuditStep,
    actor: AuditActor,
    flowId: number,
    details: Record<string, string | number>,
  ) {
    return {
      domain: 'resource' as const,
      action: AUDIT_ACTIONS[owner.scope][step],
      actor,
      subject:
        owner.scope === 'global'
          ? { type: 'flow' as const, id: flowId }
          : { type: 'resource' as const, id: owner.resourceId },
      details,
    };
  }

  /** A resource event names the flow in its details, as its subject is the resource. */
  private flowIdDetail(owner: FlowOwnerRef, flowId: number): Record<string, number> {
    return owner.scope === 'resource' ? { flowId } : {};
  }

  /** Readers show the buttons of enabled flows, so they must hear of every change to a resource's flows. */
  private flowsChanged(owner: FlowOwnerRef): void {
    this.eventEmitter.emit(FlowDefinitionsChangedEvent.EVENT_NAME, new FlowDefinitionsChangedEvent());
    if (owner.scope === 'resource') {
      this.eventEmitter.emit(ResourceFlowChangedEvent.EVENT_NAME, new ResourceFlowChangedEvent(owner.resourceId));
    }
  }

  public async create(owner: FlowOwnerRef, input: NewFlow, actor: AuditActor): Promise<FlowRecord> {
    const draft = {
      name: requireName(input.name),
      description: input.description?.trim() || null,
      enabled: input.enabled ?? true,
    };
    const resource = await this.requireOwner(owner);
    const editorMode: FlowEditorMode = resource?.type === ResourceType.Machine ? 'simple' : 'advanced';
    const flow = await this.graph.createFlow({ ...draft, editorMode }, owner);
    const fixed = { 'after.enabled': flow.enabled ? 1 : 0, ...this.flowIdDetail(owner, flow.id) };
    await this.audit.record(
      this.auditEvent(owner, 'created', actor, flow.id, {
        ...fitAuditTexts(
          { 'after.name': flow.name, ...(flow.description ? { 'after.description': flow.description } : {}) },
          fixed,
        ),
        ...fixed,
      }),
    );
    this.flowsChanged(owner);
    return flow;
  }

  public async update(owner: FlowOwnerRef, flowId: number, changes: FlowChanges, actor: AuditActor) {
    if (changes.enabled !== undefined && typeof changes.enabled !== 'boolean') {
      throw new BadRequestException('enabled must be a boolean');
    }
    if (changes.editorMode !== undefined && changes.editorMode !== 'simple' && changes.editorMode !== 'advanced') {
      throw new BadRequestException('editorMode must be simple or advanced');
    }
    const name = changes.name !== undefined ? requireName(changes.name) : undefined;
    const { flow, resource } = await this.getWithOwner(owner, flowId);
    if (changes.editorMode === 'simple' && flow.editorMode !== 'simple') {
      const refusal = this.simpleModeRefusal(owner, resource, flow);
      if (refusal) throw new BadRequestException(refusal);
      // Checked and set under the canvas lock, so a canvas save cannot leave a simple flow that does not fit.
      if (!(await this.graph.setSimpleModeIfFits(flowId, fitsSimpleFlow))) {
        throw new BadRequestException(
          'The flow holds something that simple mode cannot show. Remove it on the canvas first.',
        );
      }
    }
    if (changes.editorMode === 'advanced' && flow.editorMode !== 'advanced') await this.graph.setAdvancedMode(flowId);
    const before = { name: flow.name, description: flow.description ?? '', enabled: flow.enabled };
    if (name !== undefined) flow.name = name;
    if (changes.description !== undefined) flow.description = changes.description?.trim() || null;
    if (changes.enabled !== undefined) flow.enabled = changes.enabled;
    const saved = this.withEditorMode(resource, await this.graph.updateFlow(flow));
    await this.recordUpdate(owner, flowId, actor, before, saved);
    this.flowsChanged(owner);
    return saved;
  }

  /** Records the changed metadata fields, before and after. Nothing changed, nothing recorded. */
  private async recordUpdate(
    owner: FlowOwnerRef,
    flowId: number,
    actor: AuditActor,
    before: { name: string; description: string; enabled: boolean },
    saved: FlowRecord,
  ): Promise<void> {
    const after = { name: saved.name, description: saved.description ?? '', enabled: saved.enabled };
    const changedFields = (['name', 'description', 'enabled'] as const).filter(
      (field) => before[field] !== after[field],
    );
    if (changedFields.length === 0) return;
    const text = (prefix: 'before' | 'after', source: typeof before) =>
      Object.fromEntries(
        changedFields
          .filter((field) => field !== 'enabled')
          .map((field) => [`${prefix}.${field}`, source[field] as string]),
      );
    const enabled = changedFields.includes('enabled')
      ? { 'before.enabled': before.enabled ? 1 : 0, 'after.enabled': after.enabled ? 1 : 0 }
      : {};
    const fixed = { changedFields: JSON.stringify(changedFields), ...enabled, ...this.flowIdDetail(owner, flowId) };
    await this.audit.record(
      this.auditEvent(owner, 'updated', actor, flowId, {
        ...fitAuditTexts({ flowName: saved.name, ...text('before', before), ...text('after', after) }, fixed),
        ...fixed,
      }),
    );
  }

  /**
   * Nodes and edges go with the flow (cascade), so the canvas is read and recorded in the same transaction as the
   * delete: the audit row holds exactly what was deleted and commits or rolls back with it.
   */
  public async delete(owner: FlowOwnerRef, flowId: number, actor: AuditActor): Promise<void> {
    const flow = await this.get(owner, flowId);
    await this.graph.deleteFlow(flowId, (canvas, stopped) =>
      this.auditEvent(
        owner,
        'deleted',
        actor,
        flowId,
        canvasDetails(
          {
            ...this.flowIdDetail(owner, flowId),
            'before.name': fitAuditText(flow.name, FLOW_NAME_BYTES),
            'before.enabled': flow.enabled ? 1 : 0,
          },
          this.heldBefore(flowId, canvas, stopped),
        ) as Record<string, string | number>,
      ),
    );
    this.flowsChanged(owner);
  }

  public async getCanvas(owner: FlowOwnerRef, flowId: number): Promise<ResourceFlowResponse> {
    await this.get(owner, flowId);
    const { nodes, edges } = await this.graph.loadCanvas(flowId);
    const validationErrors: ValidationError[] = [];
    const validationContext = this.validationContext(owner);
    // Plugin validators may query external state, so bound the fanout without serializing the whole flow.
    const concurrency = 4;
    for (let index = 0; index < nodes.length; index += concurrency) {
      const batch = nodes.slice(index, index + concurrency);
      validationErrors.push(
        ...(await Promise.all(batch.map((node) => this.canvasRules.validateNodeData(node, validationContext)))).flat(),
      );
    }
    return { nodes, edges, ...(validationErrors.length ? { validationErrors } : {}) };
  }

  /** Meter nodes are checked against the meters of the flow's resource. */
  private validationContext(owner: FlowOwnerRef): Map<string, unknown> {
    return new Map<string, unknown>(owner.scope === 'resource' ? [['meterResourceId', owner.resourceId]] : []);
  }

  /**
   * The receive nodes the flow can send to: a resource flow reaches its resource's flows and the global flows, a global
   * flow the other global flows and the flows of resources the caller may see.
   */
  public async listLinkReceivers(
    owner: FlowOwnerRef,
    flowId: number,
    canSeeResource: (resourceId: number) => Promise<boolean>,
  ): Promise<LinkReceiverDto[]> {
    await this.get(owner, flowId);
    const locations = await this.graph.listLinkReceivers(
      owner.scope === 'resource'
        ? { resourceId: owner.resourceId, global: true }
        : { global: true, allResources: true },
    );
    const visible = new Set<number>();
    for (const resourceId of new Set(
      locations.flatMap(({ flow }) => (flow.resourceId === null ? [] : [flow.resourceId])),
    )) {
      if (await canSeeResource(resourceId)) visible.add(resourceId);
    }
    return locations
      .filter(({ flow }) => flow.resourceId === null || visible.has(flow.resourceId))
      .map(({ nodeId, receiverName, flow, resourceName }) => ({
        nodeId,
        name: receiverName ?? '',
        flowId: flow.id,
        flowName: flow.name,
        flowEnabled: flow.enabled,
        flowStopped: flow.stopped !== null,
        flowScope: flow.scope,
        resourceId: flow.resourceId,
        resourceName,
      }));
  }

  public async saveCanvas(
    owner: FlowOwnerRef,
    flowId: number,
    flowData: ResourceFlowSaveDto,
    actor: AuditActor,
    canSeeResource: (resourceId: number) => Promise<boolean> = async () => false,
  ): Promise<ResourceFlowResponseDto> {
    const flow = await this.get(owner, flowId);
    // While someone edits the flow, only they save it.
    if (actor.id !== null) await this.editSessions.assertMaySave(flowId, actor.id);
    this.assertMayReplace(flow, flowData);
    // The same rules as a test of the canvas; a repair must not trade one flow that cannot run for another. Foreign
    // ids are refused by `replaceCanvas`, atomically with the write.
    await this.canvasRules.assertCanvasRules(owner, flowId, flowData, canSeeResource, {
      refuseUnknownTypes: !!flow.stopped,
      refuseForeignIds: false,
    });

    const validationContext = this.validationContext(owner);
    const validationErrors: ValidationError[] = [];
    for (const nodeData of flowData.nodes) {
      validationErrors.push(...(await this.canvasRules.validateNodeData(nodeData, validationContext)));
    }

    // The canvas is replaced atomically, together with its audit row. A simple flow is one that the wizard shows
    // exactly: a canvas that no longer fits moves it to the canvas for good, in the same transaction.
    let result: Awaited<ReturnType<FlowGraphStore['replaceCanvas']>>;
    try {
      result = await this.graph.replaceCanvas(
        flowId,
        flowData,
        (canvas, stopped) => this.canvasEvent(owner, flow, actor, this.heldBefore(flowId, canvas, stopped), flowData),
        { fitsSimpleMode: fitsSimpleFlow },
      );
    } catch (error) {
      if (error instanceof FlowCanvasIdConflictError) throw this.canvasRules.canvasIdConflict(error);
      throw error;
    }
    // Deleted while the editor was saving.
    if (!result) throw new NotFoundException(`Flow with ID ${flowId} not found`);

    this.flowsChanged(owner);
    // Saving ends edit mode: the saved version runs again.
    if (actor.id !== null) await this.editSessions.endAfterSave(owner, flowId, actor.id);

    return {
      nodes: result.saved.nodes,
      edges: result.saved.edges,
      ...(validationErrors.length > 0 ? { validationErrors } : {}),
    };
  }

  /**
   * Replaces the canvas by one derived from `expected`, such as when a device of it is replaced. Nothing is written
   * when the canvas changed since it was read (that would undo somebody's work), when `assertMayWrite` refuses inside
   * the transaction, or when the flow was deleted.
   */
  public async rewriteCanvas(
    owner: FlowOwnerRef,
    flowId: number,
    expected: FlowCanvas,
    next: FlowCanvasInput,
    actor: AuditActor,
    assertMayWrite?: ReplaceCanvasOptions['assertMayWrite'],
  ): Promise<void> {
    const flow = await this.get(owner, flowId);
    const result = await this.graph.replaceCanvas(
      flowId,
      next,
      (previous) => {
        if (diffCanvas(expected, previous)) throw new ConflictException('The flow changed while it was converted.');
        return this.canvasEvent(owner, flow, actor, previous, next);
      },
      { fitsSimpleMode: fitsSimpleFlow, assertMayWrite },
    );
    // Deleted while it was converted.
    if (!result) throw new NotFoundException(`Flow with ID ${flowId} not found`);
    this.flowsChanged(owner);
  }

  /** The only copy of a stopped flow's old canvas goes with a save, so the save must say that it is the repair. */
  private assertMayReplace({ id, stopped }: FlowRecord, { repairsStoppedFlow }: ResourceFlowSaveDto): void {
    if (stopped && !repairsStoppedFlow) {
      throw new ConflictException({
        message:
          `Flow ${id} was stopped by an update and waits for its repair. Nothing was saved, as that would delete what it ` +
          'held. Reload the page to repair the flow, or send repairsStoppedFlow: true to replace it.',
        error: 'Conflict',
        statusCode: 409,
        code: FlowSaveRefusal.Stopped,
      });
    }
  }

  /** Undefined when nothing changed. */
  private canvasEvent(
    owner: FlowOwnerRef,
    { id, name }: FlowRecord,
    actor: AuditActor,
    before: AuditCanvas,
    after: AuditCanvas,
  ): AuditEvent | undefined {
    const diff = diffCanvas(before, after);
    if (!diff) return undefined;
    const details = canvasSaveDetails(before, after, diff, name, owner.scope === 'resource' ? id : undefined);
    return this.auditEvent(owner, 'canvas', actor, id, details as Record<string, string | number>);
  }

  /** Leaves a stopped flow empty. The audit row keeps what it held, as nothing else does after this. */
  public async discardStopped(owner: FlowOwnerRef, flowId: number, actor: AuditActor): Promise<void> {
    const flow = await this.get(owner, flowId);
    const empty = { nodes: [], edges: [] };
    await this.graph.replaceCanvas(flowId, empty, (canvas, stopped) =>
      this.canvasEvent(owner, flow, actor, this.heldBefore(flowId, canvas, stopped), empty),
    );
    this.flowsChanged(owner);
  }

  public async resolveNodeSchema(
    owner: FlowOwnerRef,
    flowId: number,
    nodeType: string,
    config: Record<string, unknown>,
    purpose: 'editor' | 'preview' = 'editor',
  ): Promise<ResourceFlowNodeSchemaDto> {
    await this.get(owner, flowId);
    return this.canvasRules.resolveNodeSchema(
      nodeType,
      config,
      { flowScope: owner.scope, resourceId: owner.scope === 'resource' ? owner.resourceId : null, flowId },
      purpose,
    );
  }
}
