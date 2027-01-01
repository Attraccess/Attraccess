import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Controller, HttpCode, HttpException, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { KeyedFixedWindowLimiter } from '../../common/rate-limiting/keyed-fixed-window-limiter';
import { LicenseModuleType } from '../../license/license.service';
import { RequiresLicense } from '../../license/require-license.decorator';
import { ReaderSiteTestDto } from './site-test.dto';
import { ReaderSiteTestService } from './site-test.service';

export const SITE_TESTS_PER_MINUTE = 10;

@ApiTags('Attractap')
@Controller('attractap/connection-help')
@RequiresLicense(LicenseModuleType.ATTRACTAP)
export class ConnectionHelpController {
  private readonly limiter = new KeyedFixedWindowLimiter({
    siteTest: { limit: SITE_TESTS_PER_MINUTE, windowMs: 60_000 },
  });

  constructor(private readonly siteTest: ReaderSiteTestService) {}

  @Post('site-test')
  @Auth('resources.update')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Test whether readers can connect to the configured Application URL',
    operationId: 'testReaderSite',
  })
  @ApiResponse({ status: 200, type: ReaderSiteTestDto })
  @ApiResponse({ status: 429, description: 'Too many tests; wait a minute' })
  async testSite(@Req() req: AuthenticatedRequest): Promise<ReaderSiteTestDto> {
    const result = this.limiter.take([{ name: 'siteTest', key: String(req.user.id) }]);
    if (!result.allowed) throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
    return await this.siteTest.run();
  }
}
