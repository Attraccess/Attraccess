import { Auth, type AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, Header, Inject, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { wagoAuditPrincipal } from '../audit/index';
import { WAGO_PERMISSION } from '../permissions';
import { WagoSetupLoginDto, WagoSetupStartDto } from './dto';
import { WagoSetupService } from './service';

@NotAnMcpTool('Setting up a PLC takes its login and erases it')
@Controller('wago/setup')
@Auth(WAGO_PERMISSION)
export class WagoSetupController {
  constructor(@Inject(WagoSetupService) private readonly setups: WagoSetupService) {}

  @Get('discovery')
  discover(@Query('appHost') appHost?: string, @Query('range') range?: string) {
    return this.setups.discover(appHost, range);
  }

  @Get()
  list() {
    return this.setups.list();
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.setups.get(id);
  }

  @Post('blink')
  blink(@Body() body: WagoSetupLoginDto) {
    return this.setups.blink(body);
  }

  @Post('check')
  @Header('Cache-Control', 'no-store')
  check(@Body() body: WagoSetupLoginDto) {
    return this.setups.check(body);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  start(@Body() body: WagoSetupStartDto, @Req() request: AuthenticatedRequest) {
    return this.setups.start(body, wagoAuditPrincipal(request));
  }

  @Post(':id/retry')
  retry(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    return this.setups.retry(id, wagoAuditPrincipal(request));
  }

  @Post(':id/stop')
  stop(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    return this.setups.stop(id, wagoAuditPrincipal(request));
  }
}
