import {
  Controller,
  Logger,
  Body,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Query,
} from '@nestjs/common';

import { resolvePluginChannel } from '../config/app.config';
import { ApiTags, ApiBody, ApiConsumes, ApiOperation, ApiParam, ApiResponse, ApiQuery } from '@nestjs/swagger';

import { auditActorOf } from '../audit/recorder/audit-event';

import { NpmPluginService } from './npm-plugin.service';

import { PluginAdministrationService } from './plugin-administration.service';

import { PluginUpdatePolicyDto, UpdatePluginUpdatePolicyDto } from './dto/plugin-update-policy.dto';
import { serverTimeZone } from '../common/server-time-zone';

import { PluginService } from './plugin.service';
import { isPluginRestartRequired } from './runtime/restart-required';
import { frontendAssetRoot } from './runtime/frontend-snapshots';
import { isPluginRemoved } from './runtime/removed-plugins';

import { AuthenticatedRequest, Auth, AuthAny, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';

import { randomUUID } from 'crypto';

import { FileInterceptor } from '@nestjs/platform-express';

import { createReadStream } from 'fs';
import { finished } from 'stream';
import { Response } from 'express';

import { FileUpload } from '../common/types/file-upload.types';

import { PluginSystemStatusDto } from './dto/plugin-system-status.dto';

import { RestartPluginSystemResponseDto } from './dto/restart-plugin-system-response.dto';

import { RetryPluginResponseDto } from './dto/retry-plugin-response.dto';

import { UploadPluginDto } from './dto/uploadPlugin.dto';

import { LoadedPluginManifest } from './plugin.manifest';

import { arePluginsDisabled } from './plugins-disabled';

import { OptionalSessionGuard } from './optional-session.guard';

import {
  frontendAssetSegments,
  isMissingFrontendAsset,
  openFrontendAsset,
  sanitizedPathPrefix,
} from './frontend-asset-path';
import {
  AddPluginRegistryDto,
  RemoveInstalledPluginDto,
  PluginRemovalQueryDto,
  InstallPluginDto,
  UpdateInstalledPluginPolicyDto,
  ReplaceInstalledPluginDto,
} from './dto/npm-plugin-request.dto';
import { PluginDependencyPlanDto, PluginRemovalItemDto } from './dto/plugin-dependency-plan.dto';
import { PluginRegistryDto } from './dto/plugin-registry.dto';
import {
  DeleteRemovedPluginDataDto,
  PluginDataSummaryDto,
  PluginRemovalResultDto,
  toPluginDataSummaryDto,
} from './dto/plugin-data.dto';
import { MarketplacePluginDto, MarketplaceSearchResponseDto } from './dto/marketplace-plugin.dto';
import { InstalledNpmPluginDto, InstalledPluginVersionDto } from './dto/installed-npm-plugin.dto';

export const PLUGIN_SYSTEM_INSTANCE_ID = randomUUID();

@ApiTags('Plugins')
@Controller('plugins')
export class PluginController {
  constructor(
    private readonly npmPluginService: NpmPluginService,
    private readonly pluginAdministration: PluginAdministrationService,
  ) {}

  private readonly logger = new Logger(PluginController.name);

  @Get('registries')
  @ApiResponse({ status: 200, type: PluginRegistryDto, isArray: true })
  @Auth('system.plugins.manage')
  listRegistries() {
    return this.npmPluginService.listRegistries();
  }

  @Post('registries')
  @ApiResponse({ status: 201, type: PluginRegistryDto })
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Secret management: stores an npm registry and its access token')
  addRegistry(@Body() body: AddPluginRegistryDto, @Req() req: AuthenticatedRequest) {
    return this.pluginAdministration.addRegistry(body, auditActorOf(req.user));
  }

  @Post('registries/:registryId/test')
  @Auth('system.plugins.manage')
  async testRegistry(@Param('registryId') registryId: string, @Req() req: AuthenticatedRequest) {
    await this.pluginAdministration.testRegistry(registryId, auditActorOf(req.user));
    return { ok: true };
  }

  @Delete('registries/:registryId')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Secret management: removes an npm registry and its stored access token')
  removeRegistry(@Param('registryId') registryId: string, @Req() req: AuthenticatedRequest) {
    return this.pluginAdministration.removeRegistry(registryId, auditActorOf(req.user));
  }

  @Get('npm/:packageName/metadata')
  @Auth('system.plugins.manage')
  @ApiQuery({ name: 'registryId', required: false, type: String })
  packageMetadata(@Param('packageName') packageName: string, @Query('registryId') registryId?: string) {
    return this.npmPluginService.packageMetadata(packageName, registryId);
  }

  @Get('npm/:packageName/versions')
  @Auth('system.plugins.manage')
  @ApiQuery({ name: 'registryId', required: false, type: String })
  packageVersions(@Param('packageName') packageName: string, @Query('registryId') registryId?: string) {
    return this.npmPluginService.packageVersions(packageName, registryId);
  }

  @Get('marketplace/search')
  @ApiResponse({ status: 200, type: MarketplaceSearchResponseDto })
  @Auth('system.plugins.manage')
  @ApiQuery({ name: 'query', required: false, type: String })
  @ApiQuery({ name: 'registryId', required: false, type: String })
  searchMarketplace(@Query('query') query = '', @Query('registryId') registryId?: string) {
    return this.npmPluginService.searchMarketplace(query, registryId);
  }

  @Get('marketplace/:packageName')
  @ApiResponse({ status: 200, type: MarketplacePluginDto })
  @Auth('system.plugins.manage')
  @ApiQuery({ name: 'registryId', required: false, type: String })
  marketplacePackage(@Param('packageName') packageName: string, @Query('registryId') registryId?: string) {
    return this.npmPluginService.marketplacePackage(packageName, registryId);
  }

  @Get('npm/:packageName/plan')
  @ApiResponse({ status: 200, type: PluginDependencyPlanDto })
  @Auth('system.plugins.manage')
  @ApiQuery({ name: 'spec', required: false, type: String })
  @ApiQuery({ name: 'registryId', required: false, type: String })
  dependencyPlan(
    @Param('packageName') packageName: string,
    @Query('spec') spec?: string,
    @Query('registryId') registryId?: string,
  ) {
    return this.npmPluginService.installPlan(packageName, spec, registryId);
  }

  @Get('installed/:packageName/removal-plan')
  @ApiResponse({ status: 200, type: [PluginRemovalItemDto] })
  @Auth('system.plugins.manage')
  async removalPlan(@Param('packageName') packageName: string) {
    const plan = await this.pluginAdministration.removalPlan(packageName);
    return plan.map(({ data, ...installed }) => ({ ...installed, data: data && toPluginDataSummaryDto(data) }));
  }

  @Post('installed/:packageName/remove')
  @Auth('system.plugins.manage')
  @ApiResponse({ status: 201, type: PluginRemovalResultDto })
  @NotAnMcpTool('Host lifecycle: removes executable plugin code')
  async removePackageGraph(
    @Param('packageName') packageName: string,
    @Body() body: RemoveInstalledPluginDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<PluginRemovalResultDto> {
    const result = await this.pluginAdministration.removePackageGraph(
      packageName,
      body.approvedDependants ?? [],
      auditActorOf(req.user),
      { deleteData: body.deleteData === true, confirmations: body.confirmations ?? [] },
    );
    return { ok: true, ...result };
  }

  @Post('npm/:packageName/versions/:version')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: installs executable plugin code')
  installPackage(
    @Param('packageName') packageName: string,
    @Param('version') version: string,
    @Body() body: InstallPluginDto,
    @Req() req?: AuthenticatedRequest,
  ) {
    return this.pluginAdministration.install(
      packageName,
      version,
      body.registryId,
      body.planToken,
      req && auditActorOf(req.user),
      body.followHostChannel && resolvePluginChannel() === 'next' ? 'next' : undefined,
    );
  }

  @Post('npm/:packageName')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: installs executable plugin code')
  installPackageSpec(
    @Param('packageName') packageName: string,
    @Body('spec') spec?: string,
    @Body('registryId') registryId?: string,
    @Req() req?: AuthenticatedRequest,
    @Body('planToken') planToken?: string,
  ) {
    return this.pluginAdministration.install(packageName, spec, registryId, planToken, req && auditActorOf(req.user));
  }

  @Delete('installed/:packageName')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: removes executable plugin code')
  @ApiResponse({ status: 200, type: PluginRemovalResultDto })
  async removeInstalledPackage(
    @Param('packageName') packageName: string,
    @Req() req: AuthenticatedRequest,
    @Query() query: PluginRemovalQueryDto = {},
  ): Promise<PluginRemovalResultDto> {
    const result = await this.pluginAdministration.removeInstalled(packageName, auditActorOf(req.user), {
      deleteData: query.deleteData === true,
      confirmations: query.confirmation === undefined ? [] : [query.confirmation],
    });
    return { ok: true, ...result };
  }

  @Get('installed')
  @ApiResponse({ status: 200, type: InstalledNpmPluginDto, isArray: true })
  @Auth('system.plugins.manage')
  installedPackages() {
    return this.npmPluginService.listInstalled();
  }

  @Get('update-policy')
  @ApiResponse({ status: 200, type: PluginUpdatePolicyDto })
  @Auth('system.plugins.manage')
  async updatePolicy() {
    return { ...(await this.npmPluginService.getUpdatePolicy()), serverTimeZone: serverTimeZone() };
  }

  @Post('update-policy')
  @ApiBody({ type: UpdatePluginUpdatePolicyDto })
  @ApiResponse({ status: 201, type: PluginUpdatePolicyDto })
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: changes automatic plugin updates, which install code')
  async setUpdatePolicy(@Body() body: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    const policy = await this.pluginAdministration.setUpdatePolicy(body, auditActorOf(req.user));
    return { ...policy, serverTimeZone: serverTimeZone() };
  }

  @Post('installed/check')
  @ApiResponse({ status: 201, type: InstalledNpmPluginDto, isArray: true })
  @Auth('system.plugins.manage')
  checkAllInstalledPackages(@Req() req: AuthenticatedRequest) {
    return this.pluginAdministration.checkAllInstalled(auditActorOf(req.user));
  }

  @Post('installed/:packageName/check')
  @Auth('system.plugins.manage')
  checkInstalledPackage(@Param('packageName') packageName: string, @Req() req: AuthenticatedRequest) {
    return this.pluginAdministration.checkInstalled(packageName, auditActorOf(req.user));
  }

  @Post('installed/:packageName/spec')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: changes which plugin code is installed')
  updateInstalledPackageSpec(
    @Param('packageName') packageName: string,
    @Body('requestedSpec') requestedSpec: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pluginAdministration.updateRequestedSpec(packageName, requestedSpec, auditActorOf(req.user));
  }

  @Post('installed/:packageName/update-override')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: changes which plugin code is installed')
  updateInstalledPackageOverride(
    @Param('packageName') packageName: string,
    @Body('updateOverride') updateOverride: 'inherit' | 'off' | 'patch' | 'minor' | 'follow',
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pluginAdministration.updateOverride(packageName, updateOverride, auditActorOf(req.user));
  }

  @Post('installed/:packageName/update-policy')
  @ApiResponse({ status: 201, type: InstalledNpmPluginDto })
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: changes automatic plugin updates, which install code')
  updateInstalledPackagePolicy(
    @Param('packageName') packageName: string,
    @Body() body: UpdateInstalledPluginPolicyDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pluginAdministration.updateVersionPolicy(
      packageName,
      body.requestedSpec,
      body.updateOverride,
      auditActorOf(req.user),
    );
  }

  @Get('installed/:packageName/versions')
  @ApiResponse({ status: 200, type: InstalledPluginVersionDto, isArray: true })
  @Auth('system.plugins.manage')
  installedPackageVersions(@Param('packageName') packageName: string) {
    return this.npmPluginService.installedVersionCandidates(packageName);
  }

  @Post('installed/:packageName/versions/:version')
  @ApiResponse({ status: 201, type: InstalledNpmPluginDto })
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: replaces executable plugin code')
  replaceInstalledPackage(
    @Param('packageName') packageName: string,
    @Param('version') version: string,
    @Body() body: ReplaceInstalledPluginDto,
    @Req() req?: AuthenticatedRequest,
  ) {
    return this.pluginAdministration.replaceInstalled(packageName, version, body, req && auditActorOf(req.user));
  }

  @Get()
  @UseGuards(OptionalSessionGuard)
  @ApiOperation({ summary: 'Get all plugins', operationId: 'getPlugins' })
  @ApiResponse({
    status: 200,
    description: 'The list of all plugins',
    type: [LoadedPluginManifest],
  })
  getAllPlugins(@Req() req: Partial<AuthenticatedRequest>) {
    // A removed plugin runs until the restart, but it is gone for the admin and its frontend files are: not listed.
    const plugins = PluginService.getPluginsWithLoadStatus().filter((plugin) => !isPluginRemoved(plugin.id));
    // An error text quotes whatever failed, which may be a broker URL with its password: only plugin managers read it.
    if (req.user?.effectivePermissions?.has('system.plugins.manage')) return plugins;
    return plugins.map((plugin) => ({ ...plugin, error: null }));
  }

  @Get('status')
  // Also for Settings > License: switching a plugin's module restarts the server, and the page waits for the new one.
  @AuthAny('system.plugins.manage', 'system.settings.manage')
  @ApiOperation({ summary: 'Get plugin system status', operationId: 'getPluginSystemStatus' })
  @ApiResponse({ status: 200, type: PluginSystemStatusDto })
  getPluginSystemStatus(): PluginSystemStatusDto {
    return {
      disabled: arePluginsDisabled(),
      instanceId: PLUGIN_SYSTEM_INSTANCE_ID,
      restartRequired: isPluginRestartRequired(),
    };
  }

  @Post('restart')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: restarts the API process')
  @ApiOperation({
    summary: 'Restart the API process to apply pending plugin changes',
    operationId: 'restartPluginSystem',
  })
  @ApiResponse({ status: 201, type: RestartPluginSystemResponseDto })
  async restartPluginSystem(@Req() req: AuthenticatedRequest): Promise<RestartPluginSystemResponseDto> {
    await this.pluginAdministration.restart(auditActorOf(req.user));
    return { ok: true };
  }

  @Get('removed-data')
  @Auth('system.plugins.manage')
  @ApiOperation({
    summary: 'List the data of plugins that are no longer installed',
    operationId: 'getRemovedPluginData',
  })
  @ApiResponse({ status: 200, type: [PluginDataSummaryDto] })
  async listRemovedPluginData(): Promise<PluginDataSummaryDto[]> {
    return (await this.pluginAdministration.listRemovedPluginData()).map(toPluginDataSummaryDto);
  }

  @Post('removed-data/:pluginId/delete')
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: permanently deletes plugin data')
  @ApiOperation({
    summary: 'Permanently delete the data of a plugin that is no longer installed',
    operationId: 'deleteRemovedPluginData',
  })
  @ApiResponse({ status: 201, type: PluginRemovalResultDto })
  async deleteRemovedPluginData(
    @Param('pluginId') pluginId: string,
    @Body() body: DeleteRemovedPluginDataDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<PluginRemovalResultDto> {
    const result = await this.pluginAdministration.deleteRemovedPluginData(
      pluginId,
      body.confirmation,
      auditActorOf(req.user),
    );
    return { ok: true, ...result };
  }

  @Get(':pluginId/data')
  @Auth('system.plugins.manage')
  @ApiOperation({ summary: 'Get the data a plugin keeps when it is removed', operationId: 'getPluginData' })
  @ApiResponse({ status: 200, type: PluginDataSummaryDto })
  async getPluginData(@Param('pluginId') pluginId: string): Promise<PluginDataSummaryDto> {
    return toPluginDataSummaryDto(await this.pluginAdministration.pluginDataOf(pluginId));
  }

  @Post(':pluginId/retry')
  @Auth('system.plugins.manage')
  @ApiOperation({ summary: 'Retry a failed plugin on restart', operationId: 'retryPlugin' })
  @ApiResponse({ status: 201, type: RetryPluginResponseDto })
  @NotAnMcpTool('Host lifecycle: restarts executable plugin code')
  async retryPlugin(
    @Param('pluginId') pluginId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<RetryPluginResponseDto> {
    await this.pluginAdministration.retryPlugin(pluginId, auditActorOf(req.user));
    return { ok: true };
  }

  // Also add support for loading the index.js file
  @Get(':pluginName/frontend/module-federation/*filePath')
  @ApiOperation({ summary: 'Get any frontend plugin file', operationId: 'getFrontendPluginFile' })
  @ApiParam({ name: 'filePath', type: String })
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiResponse({
    status: 200,
    description: 'The requested frontend plugin file',
    type: String,
  })
  getFrontendPluginFile(
    @Param('pluginName') pluginName: string,
    // keep the union: a plain `string` lets the global ValidationPipe comma-join the segments
    @Param('filePath') filePath: string | string[] | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const plugins = PluginService.getPlugins();
    const plugin = plugins.find((plugin) => plugin.name === pluginName);
    if (!plugin) {
      throw new NotFoundException(`Plugin ${pluginName} not found`);
    }
    if (!plugin.main.frontend) {
      throw new NotFoundException(`Plugin ${pluginName} has no frontend assets`);
    }

    const segments = frontendAssetSegments(filePath);
    // An update waiting for the restart keeps serving the frontend of the version that runs.
    const opened = openFrontendAsset(
      frontendAssetRoot(PluginService.PLUGIN_PATH, plugin),
      plugin.pluginDirectory,
      plugin.main.frontend.directory,
      segments,
    );

    if ('reason' in opened) {
      // never echo the requested or resolved path: every rejection looks like a plain missing file
      const detail = `frontend file for plugin ${pluginName} (${opened.reason}): ${sanitizedPathPrefix(segments)}`;
      if (isMissingFrontendAsset(opened.reason)) {
        this.logger.debug(`Missing ${detail}`);
      } else {
        this.logger.warn(`Refused ${detail}`);
      }
      throw new NotFoundException(`Frontend file not found for plugin ${pluginName}`);
    }

    this.logger.debug(`Serving frontend file for plugin ${pluginName}`);

    // stream the already opened file: a failed open inside the stream would answer with its absolute path.
    // Browsers enforce strict MIME checking for stylesheets.
    const fileStream = createReadStream('', { fd: opened.fd });
    // Nest pipes the stream into the response; a client that disconnects early, even before
    // this handler runs, would leave it paused with the file open
    finished(res, () => fileStream.destroy());
    return new StreamableFile(fileStream, {
      type: segments[segments.length - 1].endsWith('.css') ? 'text/css' : 'application/javascript',
    });
  }

  @Post()
  @ApiOperation({ summary: 'Upload a new plugin', operationId: 'uploadPlugin' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('pluginZip'))
  @Auth('system.plugins.manage')
  async uploadPlugin(
    @UploadedFile() file: FileUpload,
    @Body() body: UploadPluginDto,
    @Req() req: AuthenticatedRequest,
  ) {
    this.logger.log(`Uploading plugin ${file.originalname}`);
    return this.pluginAdministration.uploadPlugin(file, auditActorOf(req.user));
  }

  @Delete(':pluginId')
  @ApiOperation({ summary: 'Delete a plugin', operationId: 'deletePlugin' })
  @ApiResponse({
    status: 200,
    description: 'The plugin has been deleted',
    type: PluginRemovalResultDto,
  })
  @Auth('system.plugins.manage')
  @NotAnMcpTool('Host lifecycle: removes executable plugin code')
  async deletePlugin(
    @Param('pluginId') pluginId: string,
    @Req() req: AuthenticatedRequest,
    @Query() query: PluginRemovalQueryDto = {},
  ): Promise<PluginRemovalResultDto> {
    const result = await this.pluginAdministration.deletePlugin(pluginId, auditActorOf(req.user), {
      deleteData: query.deleteData === true,
      confirmation: query.confirmation,
    });
    return { ok: true, ...result };
  }
}
