// Adding, configuring and removing printers (permission `printers.manage`), and the plugin's settings.
import { Auth, NotAnMcpTool, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Req,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { DriverConfig } from '../drivers/contract';
import { DRIVERS, driverById } from '../drivers/registry';
import { MANAGE_PRINTERS } from '../permissions';
import { hostOf, PrinterAdmin } from '../printers/admin.service';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterInputError } from '../printers/input-error';
import { PrinterStore } from '../printers/store';
import {
  AuthorizePollDto,
  AuthorizeStartDto,
  PluginSettingsDto,
  PrinterInputDto,
  PrinterSettingsDto,
  TestPrinterDto,
} from './dto';
import { PrinterErrorsInterceptor } from './errors.interceptor';
import { adminView } from './views';

const MAX_UPLOAD_LIMIT_MB = 2000;
const MAX_RETENTION_DAYS = 36_500;
const MAX_PORT = 65_535;

@ApiTags('3D Printers')
@Auth(MANAGE_PRINTERS)
@UseInterceptors(PrinterErrorsInterceptor)
@Controller('printers')
export class PrintersController {
  constructor(
    @Inject(PrinterAdmin) private readonly admin: PrinterAdmin,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
  ) {}

  private async view(id: number) {
    const printer = await this.admin.require(id);
    return adminView(printer, this.connections.snapshot(id), Object.keys(this.store.secretsOf(printer)));
  }

  @Get('setup')
  @ApiOperation({ summary: 'The supported printer brands and the fields needed to reach each' })
  setup() {
    return DRIVERS.map((driver) => ({
      id: driver.id,
      name: driver.name,
      description: driver.description,
      steps: driver.steps,
      statusOnlyHelp: driver.statusOnlyHelp,
      setup: driver.setup,
      fileExtensions: driver.fileExtensions,
      authorize: !!driver.authorize,
    }));
  }

  @Get('list')
  @ApiOperation({ summary: 'All printers with their resource' })
  async list() {
    return (await this.store.list()).map(({ id, name, driver, resourceId }) => ({ id, name, driver, resourceId }));
  }

  @Post('discover')
  @HttpCode(200)
  @ApiOperation({ summary: 'Looks for printers on the local network' })
  discover() {
    return this.admin.discover();
  }

  @Post('test')
  @HttpCode(200)
  @NotAnMcpTool('takes printer credentials and connects to an address')
  @ApiOperation({ summary: 'Connects to a printer once without storing anything' })
  test(@Body() { printerId, ...input }: TestPrinterDto) {
    return this.admin.test(input, printerId);
  }

  private authorization(body: AuthorizeStartDto) {
    const driver = driverById(body.driver);
    if (!driver?.authorize) throw new PrinterInputError('no_confirmation');
    const port = body.port ?? null;
    if (port !== null && (port < 1 || port > MAX_PORT)) throw new PrinterInputError('port');
    const config: DriverConfig = {
      host: hostOf(body.host),
      port,
      options: {},
      secrets: {},
      pinnedCertificate: null,
    };
    return { flow: driver.authorize, config };
  }

  @Post('authorize/start')
  @HttpCode(200)
  @NotAnMcpTool('credential flow')
  @ApiOperation({ summary: 'Asks the printer for an API key that somebody confirms on it (OctoPrint)' })
  async authorizeStart(@Body() body: AuthorizeStartDto) {
    const { flow, config } = this.authorization(body);
    return (await flow.start(config, this.connections.driverContext())) ?? { token: null, confirmUrl: null };
  }

  @Post('authorize/poll')
  @HttpCode(200)
  @NotAnMcpTool('answers with an API key')
  @ApiOperation({ summary: 'Whether the confirmation was given' })
  authorizePoll(@Body() body: AuthorizePollDto) {
    const { flow, config } = this.authorization(body);
    return flow.poll(config, body.token, this.connections.driverContext());
  }

  @Get('settings')
  @ApiOperation({ summary: 'How long prints are kept and how large an upload may be' })
  settings() {
    return this.store.settings();
  }

  @Put('settings')
  @ApiOperation({ summary: 'Changes history retention (null keeps everything) and upload limit' })
  async saveSettings(@Body() body: PluginSettingsDto) {
    const current = await this.store.settings();
    const days = body.retentionDays === undefined ? current.retentionDays : body.retentionDays;
    const upload = body.maxUploadMb ?? current.maxUploadMb;
    if (days !== null && (days < 1 || days > MAX_RETENTION_DAYS))
      throw new PrinterInputError('days', { max: MAX_RETENTION_DAYS });
    if (upload < 1 || upload > MAX_UPLOAD_LIMIT_MB)
      throw new PrinterInputError('upload_limit', { max: MAX_UPLOAD_LIMIT_MB });
    await this.store.saveSettings({ retentionDays: days, maxUploadMb: upload });
    return this.store.settings();
  }

  @Post()
  @NotAnMcpTool('takes printer credentials')
  @ApiOperation({ summary: 'Adds a printer after testing the connection' })
  async add(@Body() body: PrinterInputDto, @Req() request: AuthenticatedRequest) {
    const printer = await this.admin.add(request.user, body);
    return this.view(printer.id);
  }

  @Get(':id/connection')
  @ApiOperation({ summary: 'Address and settings of one printer; secrets are never returned' })
  connection(@Param('id', ParseIntPipe) id: number) {
    return this.view(id);
  }

  @Put(':id/connection')
  @NotAnMcpTool('takes printer credentials')
  @ApiOperation({ summary: 'Changes address or credentials, after testing them' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: PrinterInputDto,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.admin.update(request.user, id, body);
    return this.view(id);
  }

  @Put(':id/settings')
  @ApiOperation({ summary: 'Assigns a resource and sets what members may do' })
  async changeSettings(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: PrinterSettingsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.admin.settings(request.user, id, body);
    return this.view(id);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Removes a printer with its files and history' })
  async remove(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    await this.admin.remove(request.user, id);
  }
}
