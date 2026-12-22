import {
  FlowEdgeRecord,
  FlowNodeRecord,
  FlowScope,
  canLinkTo,
  LinkTargetSchema,
  MAX_LINK_TARGETS,
  ResourceFlowNodeType,
  ResourceType,
  getNodeDataSchema,
} from '@attraccess/application-models';

import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { ResourceNotFoundException } from '../../exceptions/resource.notFound.exception';

import { FLOW_GRAPH_STORE, FlowCanvasIdConflictError, FlowGraphStore, FlowOwnerRef } from './flow-graph.port';

import { FLOW_RESOURCE_DIRECTORY, FlowResourceDirectory } from './flow-resource-directory.port';

import { deviceNodeKindOf, type DeviceNodeKind } from '../../devices/flow/device-node-kind';

import { DeviceNodeSchemaService } from '../../devices/flow/device-node-schema.service';

import { getPluginFlowNode, getRegisteredPluginFlowNodes } from '../../plugin-system/flows/node-registry';

import { findFlowsWithoutSessionCountCheck, SharedMachineFlowWarning } from './shared-machine-flow-warnings';

import { coreNodeSchema, getCoreNodeSchemas } from './schemas/core-node-schemas';

import { ResourceFlowNodeSchemaDto } from './dto/resource-flow-node-schemas-response.dto';

import { getNodeFlowScopes } from './schemas/node-flow-scopes';

import { replacementOf } from './repair/old-node-types';
import { FlowSaveRefusal } from './flow-save-refusal';

import type { TransactionScope } from '../../database/unit-of-work';

import { z, ZodError } from 'zod';

import {
  INVALID_NODE_CONFIGURATION_MESSAGE,
  ValidationErrorCode,
  zodErrorToFieldErrors,
} from './node-validation-errors';

export interface ValidationError {
  nodeId: string;
  nodeType: string;
  field: string;
  /** Always set by this API; the editor treats a missing code (older APIs) as `invalid`. */
  code?: ValidationErrorCode;
  message: string;
  translations?: { de: string };
}

export interface ResourceFlowResponse {
  nodes: FlowNodeRecord[];
  edges: FlowEdgeRecord[];
  validationErrors?: ValidationError[];
}

/** The mode and targets of a "Send to flow" node, whatever else its settings hold. */
const LooseLinkOutSchema = z
  .object({
    mode: z.enum(['fixed', 'byName']).catch('fixed'),
    targets: z.array(z.unknown()).catch([]),
  })
  .catch({ mode: 'fixed', targets: [] });

const isCoreNodeType = (type: string): boolean =>
  Object.values(ResourceFlowNodeType).includes(type as ResourceFlowNodeType);
const isKnownNodeType = (type: string): boolean => isCoreNodeType(type) || getPluginFlowNode(type) !== undefined;

@Injectable()
export class ResourceFlowsService {
  constructor(
    @Inject(FLOW_GRAPH_STORE) protected readonly graph: FlowGraphStore,
    @Inject(FLOW_RESOURCE_DIRECTORY) protected readonly resources: FlowResourceDirectory,
    protected readonly devices: DeviceNodeSchemaService,
  ) {}

  protected readonly logger = new Logger(ResourceFlowsService.name);

  /** Flows that switch something on every start or stop without looking at how many people are using the machine. */
  public async getSharedMachineFlowWarnings(resourceId: number): Promise<SharedMachineFlowWarning[]> {
    if (!(await this.resources.find(resourceId))) {
      throw new ResourceNotFoundException(resourceId);
    }
    // The resource's flows first, then the global ones: enabled global flows run for this machine's sessions too.
    const flows = [
      ...(await this.graph.loadEnabledResourceCanvases(resourceId)),
      ...(await this.graph.loadEnabledGlobalCanvases()),
    ];
    return flows.flatMap(({ flow, canvas }) => findFlowsWithoutSessionCountCheck(canvas.nodes, canvas.edges, flow));
  }

  /** The current names of the resource's flows by id, for log entries. */
  public async flowNames(resourceId: number): Promise<Map<number, string>> {
    const flows = await this.graph.listFlows({ scope: 'resource', resourceId });
    return new Map(flows.map((flow) => [flow.id, flow.name]));
  }

  /** The 400 response for a canvas that uses ids another flow owns (node and edge ids are global). */
  public canvasIdConflict(error: FlowCanvasIdConflictError): BadRequestException {
    return new BadRequestException({
      message: [
        ...error.nodeIds.map((id) => `Node id ${id} is already used by another flow`),
        ...error.edgeIds.map((id) => `Edge id ${id} is already used by another flow`),
      ],
      error: 'Bad Request',
      statusCode: 400,
      nodeIds: error.nodeIds,
      edgeIds: error.edgeIds,
    });
  }

  /**
   * The rules a canvas meets before it is saved or tested, in this order: no node type of an earlier version, (with
   * `refuseUnknownTypes`) no type nobody offers, only nodes the scope can use, every id once, edges between its own
   * nodes, allowed "Send to flow" targets and (with `refuseForeignIds`) no node or edge id of another flow. Throws the
   * 400 (or 403) of the first rule it breaks. A save checks foreign ids itself, atomically with the write.
   */
  public async assertCanvasRules(
    owner: FlowOwnerRef,
    flowId: number,
    canvas: {
      nodes: { id: string; type: string; data?: Record<string, unknown> | null }[];
      edges: { id: string; source: string; target: string }[];
    },
    canSeeResource: (resourceId: number) => Promise<boolean>,
    options: { refuseUnknownTypes: boolean; refuseForeignIds: boolean },
  ): Promise<void> {
    this.assertNoReplacedNodes(canvas.nodes);
    if (options.refuseUnknownTypes) this.assertKnownNodeTypes(canvas.nodes);
    this.assertNodesSupportScope(canvas.nodes, owner.scope);
    this.assertUniqueIds(canvas.nodes, canvas.edges);
    this.assertEdgesReferenceNodes(canvas.nodes, canvas.edges);
    await this.assertLinkTargets(owner, flowId, canvas.nodes, canSeeResource);
    if (options.refuseForeignIds) {
      const { nodeIds, edgeIds } = await this.graph.findIdsOwnedElsewhere(flowId, {
        nodeIds: canvas.nodes.map((node) => node.id),
        edgeIds: canvas.edges.map((edge) => edge.id),
      });
      if (nodeIds.length > 0 || edgeIds.length > 0) {
        throw this.canvasIdConflict(new FlowCanvasIdConflictError(nodeIds, edgeIds));
      }
    }
  }

  /** Rejects a canvas that contains a node the flow's scope cannot use; the error names every such node. */
  public assertNodesSupportScope(nodes: { id: string; type: string }[], scope: FlowScope): void {
    const unsupported = nodes.filter((node) => {
      const scopes = getNodeFlowScopes(node.type);
      // Unknown types are reported by the regular node validation.
      return scopes !== undefined && !scopes.includes(scope);
    });
    this.rejectNodeTypes(unsupported, ({ id, type }) => `Node ${id} (${type}) cannot be used in ${scope} flows`);
  }

  private rejectNodeTypes(
    nodes: { id: string; type: string }[],
    message: (node: { id: string; type: string }) => string,
    code?: FlowSaveRefusal,
  ) {
    if (nodes.length === 0) return;
    throw new BadRequestException({
      message: nodes.map(message),
      error: 'Bad Request',
      statusCode: 400,
      nodes: nodes.map((node) => ({ nodeId: node.id, nodeType: node.type })),
      ...(code && { code }),
    });
  }

  /** Rejects node types of version 1: they come from a page or script that is older than the update and never run. */
  public assertNoReplacedNodes(nodes: { id: string; type: string }[]): void {
    this.rejectNodeTypes(
      nodes.filter(({ type }) => replacementOf(type)),
      ({ id, type }) =>
        `Node ${id} (${type}) is from an earlier version of Attraccess: use ${replacementOf(type)} instead. ` +
        'If you did not change the node, reload the page: the update has already converted the saved flow.',
      FlowSaveRefusal.NodesReplaced,
    );
  }

  /** Rejects node types nobody offers; for a repair, which must not trade one flow that cannot run for another. */
  public assertKnownNodeTypes(nodes: { id: string; type: string }[]): void {
    this.rejectNodeTypes(
      nodes.filter(({ type }) => !isKnownNodeType(type)),
      ({ id, type }) => `Node ${id} has the unknown type ${type}`,
      FlowSaveRefusal.NodesUnknown,
    );
  }

  /** Rejects a canvas that uses a node id or an edge id twice; the database cannot hold both. */
  public assertUniqueIds(nodes: { id: string }[], edges: { id: string }[]): void {
    const repeated = (items: { id: string }[]) => [
      ...new Set(items.map((item) => item.id).filter((id, index, ids) => ids.indexOf(id) !== index)),
    ];
    const nodeIds = repeated(nodes);
    const edgeIds = repeated(edges);
    if (nodeIds.length === 0 && edgeIds.length === 0) return;
    throw new BadRequestException({
      message: [
        ...nodeIds.map((id) => `Node id ${id} is used more than once`),
        ...edgeIds.map((id) => `Edge id ${id} is used more than once`),
      ],
      error: 'Bad Request',
      statusCode: 400,
      nodeIds,
      edgeIds,
    });
  }

  /** Rejects a canvas with an edge whose source or target is not one of its nodes; the error names every such edge. */
  public assertEdgesReferenceNodes(
    nodes: { id: string }[],
    edges: { id: string; source: string; target: string }[],
  ): void {
    const nodeIds = new Set(nodes.map((node) => node.id));
    const dangling = edges.filter((edge) => !nodeIds.has(edge.source) || !nodeIds.has(edge.target));
    if (dangling.length > 0) {
      throw new BadRequestException({
        message: dangling.map(
          (edge) => `Edge ${edge.id} connects ${edge.source} to ${edge.target}, but the flow has no such node`,
        ),
        error: 'Bad Request',
        statusCode: 400,
        edges: dangling.map((edge) => ({ edgeId: edge.id, source: edge.source, target: edge.target })),
      });
    }
  }

  /**
   * The reach rules of "Send to flow": a resource flow sends to its own resource's flows and to global flows, a global
   * flow to other global flows and to the flows of resources. Fixed targets must be receive nodes. A target that does
   * not exist (any more) is allowed: the run fails when it reaches it, and the editor warns.
   *
   * - 400 for a send-by-name node in a resource flow, a target that is no receiver, or one in another resource.
   * - 403 for a target in a resource the user cannot see (global flows only), so names stay private.
   */
  public async assertLinkTargets(
    owner: FlowOwnerRef,
    flowId: number,
    nodes: { id: string; type: string; data?: Record<string, unknown> | null }[],
    canSeeResource: (resourceId: number) => Promise<boolean>,
  ): Promise<void> {
    // Read loosely: a node whose other settings are invalid (only a validation error, the canvas still saves) must
    // not slip past the reach and visibility rules.
    const sends = nodes
      .filter((node) => node.type === ResourceFlowNodeType.LINK_OUT)
      .map((node) => ({ node, data: LooseLinkOutSchema.parse(node.data ?? {}) }));
    const problems: string[] = [];

    for (const { node, data } of sends) {
      if (data.mode === 'byName' && owner.scope === 'resource') {
        problems.push(`Node ${node.id}: sending to receivers by name only works in global flows`);
      }
    }
    const oversized = sends.filter(({ data }) => data.targets.length > MAX_LINK_TARGETS);
    if (oversized.length > 0) {
      // Checked before any lookup, so a huge list never reaches the database.
      throw new BadRequestException({
        message: oversized.map(
          ({ node }) => `Node ${node.id}: a "Send to flow" node may have at most ${MAX_LINK_TARGETS} targets`,
        ),
        error: 'Bad Request',
        statusCode: 400,
      });
    }

    const targets = sends.flatMap(({ node, data }) =>
      data.mode === 'fixed'
        ? data.targets.flatMap((raw) => {
            const target = LinkTargetSchema.safeParse(raw);
            return target.success ? [{ ...target.data, sender: node.id }] : [];
          })
        : [],
    );
    const ownNodes = new Map(nodes.map((node) => [node.id, node]));
    const outside = targets.filter((target) => target.flowId !== flowId);
    const locations = outside.length > 0 ? await this.graph.locateNodes(outside) : [];
    const located = new Map(locations.map((location) => [`${location.flow.id}:${location.nodeId}`, location]));

    let hidden = false;
    for (const target of targets) {
      if (target.flowId === flowId) {
        const own = ownNodes.get(target.nodeId);
        if (own && own.type !== ResourceFlowNodeType.LINK_IN) {
          problems.push(`Node ${target.sender}: ${target.nodeId} is not a "Receive from flow" node`);
        }
        continue;
      }
      const location = located.get(`${target.flowId}:${target.nodeId}`);
      if (!location) continue;
      if (!canLinkTo(owner.scope === 'resource' ? owner.resourceId : null, location.flow.resourceId)) {
        problems.push(`Node ${target.sender}: a flow of another resource cannot be a target`);
      } else if (location.flow.resourceId !== null && owner.scope === 'global') {
        if (!(await canSeeResource(location.flow.resourceId))) hidden = true;
      }
      if (location.nodeType !== ResourceFlowNodeType.LINK_IN) {
        problems.push(`Node ${target.sender}: ${target.nodeId} is not a "Receive from flow" node`);
      }
    }

    if (hidden) throw new ForbiddenException('A target of a "Send to flow" node is not yours to manage');
    if (problems.length > 0) {
      throw new BadRequestException({ message: problems, error: 'Bad Request', statusCode: 400 });
    }
  }

  /**
   * The nodes of this type in the resource's enabled flows. With `scope`, the read joins that transaction (a lifecycle
   * transaction must not read through the main connection).
   */
  public async getNodes(
    resourceId: number,
    type: ResourceFlowNodeType,
    scope?: TransactionScope,
  ): Promise<FlowNodeRecord[]> {
    return await this.graph.findResourceNodes(resourceId, type, scope);
  }

  /** The `type` nodes of the enabled global flows with a `trigger` node: those that can act when `trigger` fires. */
  public async getGlobalNodesOfFlowsWith(
    trigger: ResourceFlowNodeType,
    type: ResourceFlowNodeType,
    scope?: TransactionScope,
  ): Promise<FlowNodeRecord[]> {
    return (await this.graph.loadEnabledGlobalCanvases(scope, { edges: false }))
      .filter(({ canvas }) => canvas.nodes.some((node) => node.type === trigger))
      .flatMap(({ canvas }) => canvas.nodes.filter((node) => node.type === type));
  }

  public async getNodesForResources(
    resourceIds: number[],
    type: ResourceFlowNodeType,
  ): Promise<Map<number, FlowNodeRecord[]>> {
    const map = new Map<number, FlowNodeRecord[]>(resourceIds.map((id) => [id, []]));
    const nodes = await this.graph.findNodesForResources(resourceIds, type);
    for (const node of nodes) {
      const bucket = map.get(node.resourceId as number);
      if (bucket) bucket.push(node);
    }
    return map;
  }

  /** Builds the schema of a node whose settings depend on what is chosen so far; for resource and global flows. */
  public async resolveNodeSchema(
    nodeType: string,
    config: Record<string, unknown>,
    flow: { flowScope: FlowScope; resourceId: number | null; flowId: number | null },
    purpose: 'editor' | 'preview' = 'editor',
  ): Promise<ResourceFlowNodeSchemaDto> {
    const deviceNode = deviceNodeKindOf(nodeType);
    if (!deviceNode) return this.resolvePluginNodeSchema(nodeType, config, flow, purpose);
    const schema = coreNodeSchema(nodeType as ResourceFlowNodeType);
    if (purpose === 'preview') {
      return {
        ...schema,
        configSchema: { ...schema.configSchema, preview: await this.devices.preview(deviceNode, config) },
      };
    }
    return { ...schema, configSchema: await this.devices.schema(deviceNode, config) };
  }

  private async resolvePluginNodeSchema(
    nodeType: string,
    config: Record<string, unknown>,
    flow: { flowScope: FlowScope; resourceId: number | null; flowId: number | null },
    purpose: 'editor' | 'preview' = 'editor',
  ): Promise<ResourceFlowNodeSchemaDto> {
    const definition = getPluginFlowNode(nodeType);
    if (!definition) {
      throw new NotFoundException(`Plugin flow node type "${nodeType}" was not found.`);
    }
    if (!(getNodeFlowScopes(nodeType) ?? []).includes(flow.flowScope)) {
      throw new BadRequestException(`Plugin flow node type "${nodeType}" cannot be used in ${flow.flowScope} flows.`);
    }

    const configSchema = definition.resolveConfigSchema
      ? await definition.resolveConfigSchema(config, purpose === 'preview' ? { ...flow, purpose } : flow)
      : definition.configSchema;
    if (!configSchema) {
      throw new Error(`Plugin flow node type "${nodeType}" does not provide a configuration schema.`);
    }

    return this.pluginNodeSchema(
      definition,
      purpose === 'preview'
        ? { dynamic: true, type: 'object', properties: {}, preview: configSchema.preview ?? [] }
        : configSchema,
    );
  }

  /** Not a schema problem: log it, and keep internal details out of the editor. */
  private unexpectedValidationFailure(nodeData: { id: string; type: string }, error: unknown): ValidationError {
    this.logger.error(`Failed to validate node ${nodeData.id} (${nodeData.type})`, (error as Error)?.stack);
    return {
      nodeId: nodeData.id,
      nodeType: nodeData.type,
      field: 'data',
      code: 'invalid',
      message: INVALID_NODE_CONFIGURATION_MESSAGE,
    };
  }

  public async validateNodeData(
    nodeData: { id: string; type: string; data: unknown },
    validationContext = new Map<string, unknown>(),
  ): Promise<ValidationError[]> {
    const errors: ValidationError[] = [];

    // Non-core types must belong to a registered plugin; reject unknown types at save time.
    if (!isCoreNodeType(nodeData.type)) {
      if (!isKnownNodeType(nodeData.type)) {
        errors.push({
          nodeId: nodeData.id,
          nodeType: nodeData.type,
          field: 'type',
          code: 'invalid',
          message: `Unknown node type: ${nodeData.type}`,
        });
      }
      const plugin = getPluginFlowNode(nodeData.type);
      if (plugin?.validateConfig) {
        try {
          const validationErrors = await plugin.validateConfig(
            nodeData.data as Record<string, unknown>,
            validationContext,
          );
          // Only the field and message: the host owns the ids and the code, and node values stay out of responses.
          errors.push(
            ...validationErrors.map(({ field, message }) => ({
              nodeId: nodeData.id,
              nodeType: nodeData.type,
              field,
              code: 'invalid' as const,
              message,
            })),
          );
        } catch (error) {
          errors.push(this.unexpectedValidationFailure(nodeData, error));
        }
      }
      return errors;
    }

    try {
      const schema = getNodeDataSchema(nodeData.type as ResourceFlowNodeType);
      const data = schema.parse(nodeData.data);
      const deviceNode = deviceNodeKindOf(nodeData.type);
      if (deviceNode)
        errors.push(...(await this.deviceNodeErrors(deviceNode, nodeData, data as Record<string, unknown>)));
      if (nodeData.type.includes('.resource.metering.') && data && typeof data === 'object' && 'meterId' in data) {
        const resourceId = validationContext.get('meterResourceId');
        if (
          typeof resourceId === 'number' &&
          !(await this.resourceMeterIds(resourceId, validationContext)).has(Number(data.meterId))
        ) {
          errors.push({
            nodeId: nodeData.id,
            nodeType: nodeData.type,
            field: 'meterId',
            code: 'invalid',
            message: 'Choose a meter belonging to this resource',
          });
        }
      }
    } catch (error) {
      if (error instanceof ZodError) {
        errors.push(
          ...zodErrorToFieldErrors(error, nodeData.data).map((fieldError) => ({
            nodeId: nodeData.id,
            nodeType: nodeData.type,
            ...fieldError,
          })),
        );
      } else {
        errors.push(this.unexpectedValidationFailure(nodeData, error));
      }
    }

    return errors;
  }

  private async deviceNodeErrors(
    kind: DeviceNodeKind,
    node: { id: string; type: string },
    config: Record<string, unknown>,
  ): Promise<ValidationError[]> {
    const errors = await this.devices.validate(kind, config);
    return errors.map((error) => ({ nodeId: node.id, nodeType: node.type, code: 'invalid', ...error }));
  }

  private resourceMeterIds(resourceId: number, validationContext: Map<string, unknown>): Promise<Set<number>> {
    const cacheKey = `resource-flow:meter-ids:${resourceId}`;
    let meterIds = validationContext.get(cacheKey) as Promise<Set<number>> | undefined;
    if (!meterIds) {
      meterIds = this.resources.meterIds(resourceId).then((ids) => new Set(ids));
      // Share the pending lookup with concurrent validators; each flow request has a fresh context.
      validationContext.set(cacheKey, meterIds);
    }
    return meterIds;
  }

  /** Pass the resource id for a resource flow; global flows have no resource and get every node, marked by scope. */
  public async getNodeSchemas(resourceId?: number): Promise<ResourceFlowNodeSchemaDto[]> {
    let resourceType: ResourceType | undefined;
    let accessOnly = false;
    if (resourceId !== undefined) {
      const resource = await this.resources.find(resourceId);

      if (!resource) {
        throw new ResourceNotFoundException(resourceId);
      }
      resourceType = resource.type;
      accessOnly = resource.accessOnly;
    }

    const coreSchemas = getCoreNodeSchemas(resourceType, accessOnly);

    // Append plugin-contributed node schemas.
    const pluginSchemas = getRegisteredPluginFlowNodes().map((definition) => {
      const configSchema =
        definition.configSchema ?? (definition.resolveConfigSchema ? { dynamic: true, properties: {} } : undefined);
      if (!configSchema) {
        throw new Error(`Plugin flow node type "${definition.type}" does not provide a configuration schema.`);
      }
      return this.pluginNodeSchema(definition, configSchema);
    });

    return [...coreSchemas, ...pluginSchemas];
  }

  public pluginNodeSchema(
    definition: NonNullable<ReturnType<typeof getPluginFlowNode>>,
    configSchema: Record<string, unknown>,
  ): ResourceFlowNodeSchemaDto {
    return {
      type: definition.type,
      label: definition.label,
      description: definition.description,
      configSchema,
      inputs: [...definition.inputs],
      outputs: [...definition.outputs],
      supportedByResource: definition.supportedByAllResources !== false,
      supportedFlowScopes: getNodeFlowScopes(definition.type) ?? [],
      isOutput: definition.isOutput ?? false,
      isInput: definition.isInput ?? false,
    };
  }
}
