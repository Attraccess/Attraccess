import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Put,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import type {
  EndpointStateView,
  HistoryPageView,
  NodeDetailView,
  NodeHealthView,
  NodeListView,
} from '../../shared/devices';
import { PROFILE_CATALOGUE, catalogueExport, type CatalogueProfile } from '../../shared/profiles';
import { principalOf } from '../connection/controller';
import { validationMessages } from '../connection/validation';
import { MATTER_OPERATIONS } from '../permissions';
import { DEFAULT_HISTORY_LIMIT, MatterHistoryService } from './history.service';
import { MatterLabelService } from './label.service';
import { MatterDeviceReadService } from './live.service';
import { endpointIdParamSchema, labelSchema, nodeIdParamSchema } from './schemas';
import { MatterEndpointStateService } from './state.service';

/** `where` names the input in messages whose issue has no path: the body, the query or a path parameter. */
function parse<S extends z.ZodType>(schema: S, value: unknown, where = 'body'): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException(validationMessages(parsed.error, where));
  return parsed.data;
}

const parseNodeId = (id: string) => parse(nodeIdParamSchema, id, 'nodeId');

const historyQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_HISTORY_LIMIT),
  /** The fabric the history is of; by default the sidecar's, or the newest one the audit log knows. */
  fabricId: nodeIdParamSchema.optional(),
});

/**
 * Admin REST API for the devices of the fabric, read live from the sidecar. No endpoint here sends a command to a
 * device: commands are in `../commands/controller`.
 */
@Controller('matter')
export class MatterDevicesController {
  constructor(
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(MatterEndpointStateService) private readonly state: MatterEndpointStateService,
    @Inject(MatterHistoryService) private readonly history: MatterHistoryService,
    @Inject(MatterLabelService) private readonly labels: MatterLabelService,
  ) {}

  @Auth(...MATTER_OPERATIONS.nodeList)
  @Get('nodes')
  listNodes(): Promise<NodeListView> {
    return this.reads.list();
  }

  @Auth(...MATTER_OPERATIONS.nodeGet)
  @Get('nodes/:nodeId')
  getNode(@Param('nodeId') nodeId: string): Promise<NodeDetailView> {
    return this.reads.detail(parseNodeId(nodeId));
  }

  @Auth(...MATTER_OPERATIONS.nodeHealth)
  @Get('nodes/:nodeId/health')
  nodeHealth(@Param('nodeId') nodeId: string): Promise<NodeHealthView> {
    return this.reads.health(parseNodeId(nodeId));
  }

  /**
   * The node's history, newest first, from the audit log alone: also for a device that left the fabric. 503 when the
   * audit log cannot be read now.
   */
  @Auth(...MATTER_OPERATIONS.nodeHistory)
  @Get('nodes/:nodeId/history')
  async nodeHistory(@Param('nodeId') id: string, @Query() query: unknown): Promise<HistoryPageView> {
    const nodeId = parseNodeId(id);
    const { cursor, limit, fabricId: asked } = parse(historyQuerySchema, query, 'query');
    const fabricId = asked ?? (await this.reads.fabricId()) ?? (await this.history.latestFabricId());
    if (fabricId === null) throw new NotFoundException('There is no Matter fabric to read a history of.');
    const page = await this.history.page(fabricId, nodeId, cursor, limit);
    if (page.status !== 'ok') throw new ServiceUnavailableException('The audit log cannot be read right now.');
    return page;
  }

  /** Writes the device's own name (NodeLabel). */
  @Auth(...MATTER_OPERATIONS.nodeLabel)
  @Put('nodes/:nodeId/label')
  writeLabel(@Param('nodeId') nodeId: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.labels.write(parseNodeId(nodeId), parse(labelSchema, body), principalOf(request));
  }

  @Auth(...MATTER_OPERATIONS.endpointState)
  @Get('nodes/:nodeId/endpoints/:endpointId/state')
  endpointState(@Param('nodeId') nodeId: string, @Param('endpointId') endpointId: string): Promise<EndpointStateView> {
    return this.state.read(parseNodeId(nodeId), parse(endpointIdParamSchema, endpointId, 'endpointId'));
  }

  /** The standard profile catalogue: keys, value types, units, constraints, command descriptors and label keys. */
  @Auth(...MATTER_OPERATIONS.profileCatalogue)
  @Get('profiles')
  profileCatalogue(): { profiles: CatalogueProfile[] } {
    return { profiles: catalogueExport(PROFILE_CATALOGUE) };
  }
}
