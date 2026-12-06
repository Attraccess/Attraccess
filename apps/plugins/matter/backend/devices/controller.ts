import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Optional,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z as zod } from 'zod';
import { MATTER_OPERATIONS } from '../permissions';
import { principalOf } from '../connection/controller';
import { validationMessages } from '../connection/validation';
import { MatterDeviceEventService } from './device-events.service';
import { DEFAULT_HISTORY_LIMIT, MatterHistoryService, type HistoryPage } from './history.service';
import { MatterLifecycleService } from './lifecycle.service';
import { MatterReconciliationService, type ReconciliationStatusView } from './reconciliation.service';
import {
  claimSchema,
  forceRemoveSchema,
  idParamSchema,
  listQuerySchema,
  metadataSchema,
  relinkSchema,
} from './schemas';
import { MatterStateService, type IngestStats } from './state.service';
import { endpointView, healthView, nodeDetailView, nodeView } from './views';
import type { StateEntryView } from './state-machine';
import { PROFILE_CATALOGUE, catalogueExport, type CapabilityState, type CatalogueProfile } from '../../shared/profiles';
import type { z } from 'zod';

/** `where` names the input in messages whose issue has no path: the body, the query or a path parameter. */
function parse<S extends z.ZodType>(schema: S, value: unknown, where = 'body'): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException(validationMessages(parsed.error, where));
  return parsed.data;
}

const parseId = (id: string): string => parse(idParamSchema, id, 'id');

const historyQuerySchema = zod.strictObject({
  cursor: zod.string().min(1).max(256).optional(),
  limit: zod.coerce.number().int().min(1).max(100).default(DEFAULT_HISTORY_LIMIT),
});

export type ReconciliationStatusResponse = ReconciliationStatusView & {
  /** Event counters since the plugin started: applied, and ignored by reason. */
  events: IngestStats;
};

/**
 * Admin REST API for Matter nodes and endpoints. No endpoint here sends a command to a device: commands are in
 * `../commands/controller`.
 */
@Controller('matter')
export class MatterDevicesController {
  constructor(
    @Inject(MatterLifecycleService) private readonly lifecycle: MatterLifecycleService,
    @Inject(MatterReconciliationService) private readonly reconciliation: MatterReconciliationService,
    @Inject(MatterStateService) private readonly state: MatterStateService,
    @Optional() @Inject(MatterDeviceEventService) private readonly deviceEvents?: MatterDeviceEventService,
    @Optional() @Inject(MatterHistoryService) private readonly history?: MatterHistoryService,
  ) {}

  private async healthOf(nodeRefs: string[]) {
    return this.deviceEvents ? this.deviceEvents.healthOf(nodeRefs) : new Map();
  }

  @Auth(...MATTER_OPERATIONS.nodeList)
  @Get('nodes')
  async listNodes(@Query() query: unknown) {
    const filter = parse(listQuerySchema, query, 'query');
    const nodes = await this.lifecycle.listNodes(filter);
    const counts = await this.lifecycle.endpointCounts(nodes.map((node) => node.id));
    const health = await this.healthOf(nodes.map((node) => node.id));
    return nodes.map((node) => ({
      ...nodeView(node),
      endpointCount: counts.get(node.id) ?? 0,
      health: healthView(health.get(node.id) ?? null),
    }));
  }

  @Auth(...MATTER_OPERATIONS.nodeGet)
  @Get('nodes/:id')
  async getNode(@Param('id') id: string) {
    const detail = await this.lifecycle.getNode(parseId(id));
    const health = (await this.healthOf([detail.node.id])).get(detail.node.id) ?? null;
    return { ...nodeDetailView(detail, health), health: healthView(health) };
  }

  @Auth(...MATTER_OPERATIONS.nodeHealth)
  @Get('nodes/:id/health')
  async nodeHealth(@Param('id') id: string) {
    const { node } = await this.lifecycle.getNode(parseId(id));
    return healthView((await this.healthOf([node.id])).get(node.id) ?? null);
  }

  /** The node's Actuation History, newest first, from the audit log. 503 when the audit log cannot be read now. */
  @Auth(...MATTER_OPERATIONS.nodeHistory)
  @Get('nodes/:id/history')
  async nodeHistory(@Param('id') id: string, @Query() query: unknown): Promise<Extract<HistoryPage, { status: 'ok' }>> {
    const { cursor, limit } = parse(historyQuerySchema, query, 'query');
    const { node } = await this.lifecycle.getNode(parseId(id));
    const page = this.history ? await this.history.page(node.id, cursor, limit) : { status: 'unavailable' as const };
    if (page.status !== 'ok') throw new ServiceUnavailableException('The audit log cannot be read right now.');
    return page;
  }

  @Auth(...MATTER_OPERATIONS.nodeUpdate)
  @Patch('nodes/:id')
  async updateNode(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return nodeView(await this.lifecycle.updateNode(parseId(id), parse(metadataSchema, body), principalOf(request)));
  }

  @Auth(...MATTER_OPERATIONS.nodeClaim)
  @Post('nodes/:id/claim')
  @HttpCode(200)
  async claim(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return nodeView(await this.lifecycle.claim(parseId(id), parse(claimSchema, body ?? {}), principalOf(request)));
  }

  @Auth(...MATTER_OPERATIONS.nodeRelink)
  @Post('nodes/:id/relink')
  @HttpCode(200)
  async relink(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return nodeView(await this.lifecycle.relink(parseId(id), parse(relinkSchema, body), principalOf(request)));
  }

  @Auth(...MATTER_OPERATIONS.nodeRepair)
  @Post('nodes/:id/repair')
  @HttpCode(200)
  async repair(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return nodeView(await this.lifecycle.repair(parseId(id), principalOf(request)));
  }

  @Auth(...MATTER_OPERATIONS.nodeArchive)
  @Post('nodes/:id/archive')
  @HttpCode(200)
  async archive(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return nodeView(await this.lifecycle.archive(parseId(id), principalOf(request)));
  }

  @Auth(...MATTER_OPERATIONS.nodeRestore)
  @Post('nodes/:id/restore')
  @HttpCode(200)
  async restore(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return nodeView(await this.lifecycle.restore(parseId(id), principalOf(request)));
  }

  @Auth(...MATTER_OPERATIONS.nodeForceRemove)
  @Post('nodes/:id/force-remove')
  @HttpCode(200)
  async forceRemove(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    parse(forceRemoveSchema, body);
    return nodeView(await this.lifecycle.forceRemove(parseId(id), principalOf(request)));
  }

  @Auth(...MATTER_OPERATIONS.endpointUpdate)
  @Patch('endpoints/:id')
  async updateEndpoint(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return endpointView(
      await this.lifecycle.updateEndpoint(parseId(id), parse(metadataSchema, body), principalOf(request)),
    );
  }

  @Auth(...MATTER_OPERATIONS.endpointState)
  @Get('endpoints/:id/state')
  async endpointState(
    @Param('id') id: string,
  ): Promise<{ endpointRef: string; states: StateEntryView[]; capabilities: CapabilityState[] }> {
    const endpoint = await this.lifecycle.getEndpoint(parseId(id));
    // `states` is the per-attribute state as before; `capabilities` adds the normalized standard profiles.
    return { endpointRef: endpoint.id, ...(await this.state.readCapabilities(endpoint)) };
  }

  /** The standard profile catalogue: keys, value types, units, constraints, command descriptors and label keys. */
  @Auth(...MATTER_OPERATIONS.profileCatalogue)
  @Get('profiles')
  profileCatalogue(): { profiles: CatalogueProfile[] } {
    return { profiles: catalogueExport(PROFILE_CATALOGUE) };
  }

  @Auth(...MATTER_OPERATIONS.reconciliationStatus)
  @Get('reconciliation')
  async reconciliationStatus(): Promise<ReconciliationStatusResponse> {
    return { ...(await this.reconciliation.status()), events: { ...this.state.stats } };
  }

  /** Runs a reconciliation now (or joins the one in progress) and returns the resulting status. */
  @Auth(...MATTER_OPERATIONS.reconciliationRun)
  @Post('reconciliation')
  @HttpCode(200)
  async trigger(@Req() request: AuthenticatedRequest): Promise<ReconciliationStatusResponse> {
    return { ...(await this.reconciliation.request(principalOf(request))), events: { ...this.state.stats } };
  }
}
