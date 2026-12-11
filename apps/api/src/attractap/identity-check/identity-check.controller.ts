import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Req, Body } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';
import { AuthenticatedRequest, SessionAuth } from '@attraccess/plugins-backend-sdk';
import { RECOVERY_PERMISSION } from '../../users-and-auth/auth/two-factor-recovery/admin-recovery.service';
import { RequiresLicense } from '../../license/require-license.decorator';
import { LicenseModuleType } from '../../license/license.service';
import { AttractapService } from '../attractap.service';
import { isPaired } from '../reader-pairing';
import { AttractapCardHandler } from '../websockets/handlers/card/card.handler';
import { ReaderRouter } from '../websockets/reader-router';
import { IdentityCheckService, type IdentityCheckState } from './identity-check.service';

class IdentityCheckReaderDto {
  @ApiProperty() id: number;
  @ApiProperty() name: string;
}

class IdentityCheckOptionsDto {
  @ApiProperty({ description: 'Whether the user has an active card that proves a key (UID-only cards do not count)' })
  eligible: boolean;
  @ApiProperty({ type: [IdentityCheckReaderDto], description: 'Paired readers that are online' })
  readers: IdentityCheckReaderDto[];
}

class StartIdentityCheckDto {
  @ApiProperty({ description: 'The reader the person taps their card on' })
  @IsInt()
  @Min(1)
  readerId: number;
}

class IdentityCheckDto {
  @ApiProperty() id: string;
  @ApiProperty() readerId: number;
  @ApiProperty({ enum: ['armed', 'passed', 'expired', 'used'], enumName: 'IdentityCheckState' })
  state: IdentityCheckState;
  @ApiProperty({ description: 'The reader waits for the card until then' }) armedUntil: Date;
  @ApiProperty({ nullable: true }) passedAt: Date | null;
}

/** Card-tap identity checks for the recovery of a user's two-factor sign-in (ATT-1471). */
@ApiTags('Attractap')
@Controller('users/:userId/two-factor/identity-checks')
@RequiresLicense(LicenseModuleType.ATTRACTAP)
export class IdentityCheckController {
  constructor(
    private readonly checks: IdentityCheckService,
    private readonly attractapService: AttractapService,
    private readonly router: ReaderRouter,
    private readonly cardHandler: AttractapCardHandler,
  ) {}

  @SessionAuth(RECOVERY_PERMISSION)
  @Get('options')
  @ApiOperation({
    summary: 'Whether a card-tap check is possible for the user, and at which readers',
    operationId: 'listTwoFactorIdentityCheckReaders',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, type: IdentityCheckOptionsDto })
  async options(@Param('userId', ParseIntPipe) userId: number): Promise<IdentityCheckOptionsDto> {
    const eligible = await this.checks.userHasAesCard(userId);
    if (!eligible) return { eligible, readers: [] };
    const paired = (await this.attractapService.getPairedReaders()).filter(isPaired);
    const online = await Promise.all(
      paired.map(async (reader) => ((await this.router.holders(reader.id)).length > 0 ? reader : null)),
    );
    return {
      eligible,
      readers: online
        .filter((reader): reader is NonNullable<typeof reader> => !!reader)
        .map(({ id, name }) => ({ id, name })),
    };
  }

  @SessionAuth(RECOVERY_PERMISSION)
  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Arm a reader for 120 seconds: the user taps their card on it',
    operationId: 'startTwoFactorIdentityCheck',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, type: IdentityCheckDto })
  @ApiResponse({ status: 409, description: 'READER_BUSY' })
  async start(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() body: StartIdentityCheckDto,
  ): Promise<IdentityCheckDto> {
    const check = await this.checks.start(
      { readerId: body.readerId, userId, adminId: request.user.id },
      this.cardHandler.isReaderBusy(body.readerId),
    );
    return { id: check.id, readerId: check.readerId, state: 'armed', armedUntil: check.armedUntil, passedAt: null };
  }

  @SessionAuth(RECOVERY_PERMISSION)
  @Get(':checkId')
  @ApiOperation({ summary: 'The result of a card-tap check', operationId: 'getTwoFactorIdentityCheck' })
  @ApiParam({ name: 'userId', type: Number })
  @ApiParam({ name: 'checkId', type: String })
  @ApiResponse({ status: 200, type: IdentityCheckDto })
  async get(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Param('checkId', ParseUUIDPipe) checkId: string,
  ): Promise<IdentityCheckDto> {
    const view = await this.checks.status(checkId, request.user.id, userId);
    return {
      id: view.id,
      readerId: view.readerId,
      state: view.state,
      armedUntil: view.armedUntil,
      passedAt: view.passedAt,
    };
  }

  @SessionAuth(RECOVERY_PERMISSION)
  @Delete(':checkId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Stop waiting for a card', operationId: 'cancelTwoFactorIdentityCheck' })
  @ApiParam({ name: 'userId', type: Number })
  @ApiParam({ name: 'checkId', type: String })
  async cancel(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Param('checkId', ParseUUIDPipe) checkId: string,
  ): Promise<void> {
    await this.checks.cancel(checkId, request.user.id, userId);
  }
}
