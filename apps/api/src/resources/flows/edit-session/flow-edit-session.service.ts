import { randomUUID } from 'node:crypto';
import { formatUserDisplayName } from '@attraccess/shared';
import type { FlowEditLease, FlowTestState } from '@attraccess/application-models';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FLOW_GRAPH_STORE, type FlowGraphStore, type FlowOwnerRef } from '../flow-graph.port';
import { FlowDefinitionsChangedEvent } from '../events/flow-definitions-changed.event';
import { ResourceFlowChangedEvent } from '../events/resource-flow-changed.event';
import { ResourceFlowsService } from '../resource-flows.service';
import type { FlowEditSessionDto, StartFlowTestDto } from '../dto/flow-edit-session.dto';
import { FLOW_EDIT_LEASE_STORE, type FlowEditLeaseStore } from './flow-edit-lease.port';
import { MAX_TEST_EDGES, MAX_TEST_NODES } from '../dto/flow-edit-session.dto';
import { nodesOnTheWayTo, startsRunsOnEvents } from './test-draft';

/**
 * How long a flow stays paused after the editor's last renewal. The editor renews about every 15 s; a browser that
 * throttles the timers of a background tab to one a minute still renews in time.
 */
export const EDIT_LEASE_MS = 90_000;
/** How long a test waits for a trigger. */
export const TEST_LISTEN_MS = 10 * 60_000;

/** Refusal codes of the edit session; the editor shows them in the user's language. */
export enum FlowEditRefusal {
  /** Someone else edits the flow. */
  EditedByOther = 'FLOW_EDITED_BY_OTHER',
  /** Saving or testing needs the edit lease, which this user does not hold (any more). */
  NotEditing = 'FLOW_NOT_IN_EDIT_MODE',
  /** "Load input data" for a node that no trigger leads to (nothing at all, or only steps without a trigger). */
  TargetUnreachable = 'FLOW_TEST_TARGET_UNREACHABLE',
}

export interface FlowEditor {
  id: number;
  username: string;
  firstName?: string | null;
  lastName?: string | null;
}

/**
 * Edit mode of a flow (ATT-1691). The open editor holds a lease, renewed by its heartbeat; while the lease lasts the
 * flow is paused for everyone: its saved version reacts to no event, and events in that time are dropped. One person
 * edits at a time and nobody takes over. The editor can test its unsaved canvas: the next matching trigger runs it once,
 * for real (see `FlowTestRun`). Saving or leaving ends the lease; an editor that goes away lets it run out.
 */
@Injectable()
export class FlowEditSessionService {
  constructor(
    @Inject(FLOW_EDIT_LEASE_STORE) private readonly leases: FlowEditLeaseStore,
    @Inject(FLOW_GRAPH_STORE) private readonly graph: FlowGraphStore,
    private readonly canvasRules: ResourceFlowsService,
    private readonly events: EventEmitter2,
  ) {}

  private async requireFlow(owner: FlowOwnerRef, flowId: number) {
    const flow = await this.graph.findFlow(flowId, owner);
    if (!flow) throw new NotFoundException(`Flow with ID ${flowId} not found`);
    return flow;
  }

  private toDto(lease: FlowEditLease | null, userId: number): FlowEditSessionDto {
    return { lease, isMine: lease?.holder.userId === userId, leaseMs: EDIT_LEASE_MS };
  }

  /** Triggers are read anew: a paused flow and a test's canvas change what may start a run. */
  private triggersChanged(owner: FlowOwnerRef): void {
    this.events.emit(FlowDefinitionsChangedEvent.EVENT_NAME, new FlowDefinitionsChangedEvent());
    if (owner.scope === 'resource') {
      this.events.emit(ResourceFlowChangedEvent.EVENT_NAME, new ResourceFlowChangedEvent(owner.resourceId));
    }
  }

  private editedByOther(lease: FlowEditLease): ConflictException {
    return new ConflictException({
      message: `${lease.holder.displayName} edits this flow since ${lease.startedAt}; it can only be viewed until then.`,
      error: 'Conflict',
      statusCode: 409,
      code: FlowEditRefusal.EditedByOther,
      holder: lease.holder,
      since: lease.startedAt,
    });
  }

  private notEditing(): ConflictException {
    return new ConflictException({
      message: 'Start editing the flow first: its edit lease has ended or belongs to nobody.',
      error: 'Conflict',
      statusCode: 409,
      code: FlowEditRefusal.NotEditing,
    });
  }

  public async status(owner: FlowOwnerRef, flowId: number, userId: number): Promise<FlowEditSessionDto> {
    await this.requireFlow(owner, flowId);
    return this.toDto(await this.leases.read(flowId, new Date()), userId);
  }

  /** Enters edit mode, or extends it: the flow is paused for another {@link EDIT_LEASE_MS}. */
  public async enter(owner: FlowOwnerRef, flowId: number, user: FlowEditor): Promise<FlowEditSessionDto> {
    await this.requireFlow(owner, flowId);
    const now = new Date();
    const before = await this.leases.read(flowId, now);
    const holder = { userId: user.id, displayName: formatUserDisplayName(user) };
    const lease = await this.leases.acquire(flowId, holder, now, new Date(now.getTime() + EDIT_LEASE_MS));
    if (!lease) throw new NotFoundException(`Flow with ID ${flowId} not found`);
    if (lease.holder.userId !== user.id) throw this.editedByOther(lease);
    if (before?.holder.userId !== user.id) this.triggersChanged(owner);
    return this.toDto(lease, user.id);
  }

  /**
   * The editor's heartbeat: extends this user's lease by {@link EDIT_LEASE_MS}, also one that ran out meanwhile (with
   * its test), but never starts one. A renewal that arrives after "Save" or "Stop editing" ended the lease, or after
   * someone else took the flow, is refused with {@link FlowEditRefusal.NotEditing} and pauses nothing.
   */
  public async renew(owner: FlowOwnerRef, flowId: number, userId: number): Promise<FlowEditSessionDto> {
    await this.requireFlow(owner, flowId);
    const now = new Date();
    const before = await this.leases.read(flowId, now);
    const lease = await this.leases.renew(flowId, userId, now, new Date(now.getTime() + EDIT_LEASE_MS));
    if (!lease) throw this.notEditing();
    // A lease that had run out paused nothing any more; renewed, it pauses the flow again.
    if (before?.holder.userId !== userId) this.triggersChanged(owner);
    return this.toDto(lease, userId);
  }

  /** Leaves edit mode: the flow runs again at once. A lease of someone else stays. */
  public async leave(owner: FlowOwnerRef, flowId: number, userId: number): Promise<FlowEditSessionDto> {
    await this.requireFlow(owner, flowId);
    await this.leases.release(flowId, userId, new Date());
    this.triggersChanged(owner);
    return this.toDto(await this.leases.read(flowId, new Date()), userId);
  }

  /** Saving needs the lease when someone holds one; a flow nobody edits can be saved as before (scripts, API tokens). */
  public async assertMaySave(flowId: number, userId: number): Promise<void> {
    const lease = await this.leases.read(flowId, new Date());
    if (lease && lease.holder.userId !== userId) throw this.editedByOther(lease);
  }

  /** "Save" ends edit mode: the saved version runs from now on. */
  public async endAfterSave(owner: FlowOwnerRef, flowId: number, userId: number): Promise<void> {
    const lease = await this.leases.read(flowId, new Date());
    if (lease && lease.holder.userId !== userId) return;
    // Also an own lease that ran out: released, no late renewal can bring it back and pause the flow again.
    await this.leases.release(flowId, userId, new Date());
    if (lease) this.triggersChanged(owner);
  }

  /**
   * Arms a test of the unsaved canvas: the next matching trigger runs it once, within {@link TEST_LISTEN_MS}. With
   * `targetNodeId` only the nodes on the way to that node run ("Load input data").
   */
  public async startTest(
    owner: FlowOwnerRef,
    flowId: number,
    user: FlowEditor,
    draft: StartFlowTestDto,
    canSeeResource: (resourceId: number) => Promise<boolean>,
  ): Promise<FlowEditSessionDto> {
    const flow = await this.requireFlow(owner, flowId);
    if (flow.stopped) throw new BadRequestException('A stopped flow is repaired and saved before it can be tested.');
    if (draft.nodes.length > MAX_TEST_NODES || draft.edges.length > MAX_TEST_EDGES) {
      throw new BadRequestException(
        `A test takes at most ${MAX_TEST_NODES} nodes and ${MAX_TEST_EDGES} edges; save the flow to run a larger one.`,
      );
    }
    // The rules of saving: a test runs for real, and its canvas stands in for the saved one on every instance. A node
    // id of another flow would stand in for that flow's node.
    await this.canvasRules.assertCanvasRules(owner, flowId, draft, canSeeResource, {
      refuseUnknownTypes: true,
      refuseForeignIds: true,
    });
    const targetNodeId = draft.targetNodeId ?? null;
    if (targetNodeId !== null) {
      if (!draft.nodes.some((node) => node.id === targetNodeId)) {
        throw new BadRequestException(`The node ${targetNodeId} is not on the canvas.`);
      }
      const onTheWay = nodesOnTheWayTo(draft.edges, targetNodeId);
      // Without a trigger on the way no event ever starts the run, and the test would wait in vain.
      if (!draft.nodes.some((node) => onTheWay.has(node.id) && startsRunsOnEvents(node.type))) {
        throw new BadRequestException({
          message: 'No trigger leads to this node, so it gets no input data.',
          error: 'Bad Request',
          statusCode: 400,
          code: FlowEditRefusal.TargetUnreachable,
        });
      }
    }

    const now = new Date();
    const lease = await this.leases.read(flowId, now);
    if (!lease) throw this.notEditing();
    if (lease.holder.userId !== user.id) throw this.editedByOther(lease);
    const test: FlowTestState = {
      id: randomUUID(),
      startedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + TEST_LISTEN_MS).toISOString(),
      targetNodeId,
      claimedAt: null,
      finishedAt: null,
      failed: null,
    };
    const canvas = {
      nodes: draft.nodes.map(({ id, type, position, data }) => ({ id, type, position, data: data ?? {} })),
      edges: draft.edges.map(({ id, source, sourceHandle, target, targetHandle }) => ({
        id,
        source,
        sourceHandle: sourceHandle ?? null,
        target,
        targetHandle: targetHandle ?? null,
      })),
    };
    if (!(await this.leases.setTest(flowId, user.id, now, test, canvas))) throw this.notEditing();
    this.triggersChanged(owner);
    return this.toDto(await this.leases.read(flowId, new Date()), user.id);
  }

  public async cancelTest(owner: FlowOwnerRef, flowId: number, userId: number): Promise<FlowEditSessionDto> {
    await this.requireFlow(owner, flowId);
    await this.leases.setTest(flowId, userId, new Date(), null, null);
    this.triggersChanged(owner);
    return this.toDto(await this.leases.read(flowId, new Date()), userId);
  }
}
