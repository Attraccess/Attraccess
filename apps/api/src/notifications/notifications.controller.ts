import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Sse,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { finalize } from 'rxjs/operators';
import { Observable } from 'rxjs';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificationPreferencesDto } from './dtos/notification-preferences.dto';
import { UpdateNotificationPreferencesDto } from './dtos/update-notification-preferences.dto';
import { UpdateWebPresenceDto } from './dtos/update-web-presence.dto';
import { NotificationLiveService } from './notification-live.service';
import { SseInstrumentation } from '../metrics/instrumentation/sse/sse.helper';
import { SystemNotificationLiveEventDto } from './dtos/system-notification-live-event.dto';
import { NotificationCentreService } from './centre/notification-centre.service';
import { UnreadNotificationCountDto, UserNotificationListDto } from './dtos/user-notification.dto';
import { PaginationOptionsDto } from '../types/request';
import { computeNextPage } from '../types/response';

const MAX_CENTRE_PAGE_SIZE = 50;

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly preferenceService: NotificationPreferenceService,
    private readonly liveService: NotificationLiveService,
    private readonly sse: SseInstrumentation,
    private readonly centre: NotificationCentreService,
  ) {}

  @Sse('live')
  @Auth()
  @ApiOperation({ summary: 'Subscribe to live system notifications', operationId: 'notificationsLive' })
  streamNotifications(@Req() req: AuthenticatedRequest): Observable<{ data: SystemNotificationLiveEventDto }> {
    const subject = this.liveService.getUserSubject(req.user.id);
    return this.sse.wrap(
      'notifications',
      subject.asObservable().pipe(finalize(() => this.liveService.deleteSubjectIfUnobserved(req.user.id))),
    );
  }

  @Get('preferences')
  @Auth()
  @ApiOperation({
    summary: 'Get the authenticated user notification preferences',
    operationId: 'notificationsGetPreferences',
  })
  @ApiResponse({ status: 200, type: NotificationPreferencesDto })
  async getPreferences(@Req() req: AuthenticatedRequest): Promise<NotificationPreferencesDto> {
    return this.preferenceService.getPreferences(req.user.id);
  }

  @Patch('preferences')
  @Auth()
  @ApiOperation({
    summary: 'Update one notification category preference',
    operationId: 'notificationsUpdatePreferences',
  })
  @ApiResponse({ status: 200, type: NotificationPreferencesDto })
  async updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesDto> {
    return this.preferenceService.updatePreferences(req.user.id, dto);
  }

  @Patch('web-presence')
  @Auth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Report whether the user is actively viewing the website',
    description:
      'Call with present=true when the tab is visible and present=false when hidden. The backend uses this to decide whether to deliver in-app toasts or fall back to push/email.',
    operationId: 'notificationsUpdateWebPresence',
  })
  @ApiResponse({ status: 204 })
  updateWebPresence(@Req() req: AuthenticatedRequest, @Body() dto: UpdateWebPresenceDto): void {
    this.liveService.setUserPresent(req.user.id, dto.present);
  }

  @Get('centre')
  @Auth()
  @ApiOperation({
    summary: "List the authenticated user's notification centre: open system alerts first, then newest first",
    operationId: 'notificationsListCentre',
  })
  @ApiResponse({ status: 200, type: UserNotificationListDto })
  async listCentre(
    @Req() req: AuthenticatedRequest,
    @Query() query: PaginationOptionsDto,
  ): Promise<UserNotificationListDto> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 10, MAX_CENTRE_PAGE_SIZE);
    const { items, total } = await this.centre.list(req.user.id, page, limit);
    return {
      data: items.map(({ userId: _userId, ...item }) => item),
      total,
      page,
      limit,
      nextPage: computeNextPage(page, limit, total),
    };
  }

  @Get('centre/unread-count')
  @Auth()
  @ApiOperation({
    summary: 'Count the unread entries of the authenticated user notification centre',
    operationId: 'notificationsCentreUnreadCount',
  })
  @ApiResponse({ status: 200, type: UnreadNotificationCountDto })
  async unreadCount(@Req() req: AuthenticatedRequest): Promise<UnreadNotificationCountDto> {
    return { count: await this.centre.unreadCount(req.user.id) };
  }

  @Post('centre/read-all')
  @Auth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Mark every entry of the authenticated user notification centre read',
    operationId: 'notificationsCentreMarkAllRead',
  })
  @ApiResponse({ status: 204 })
  async markAllRead(@Req() req: AuthenticatedRequest): Promise<void> {
    await this.centre.markAllRead(req.user.id);
  }

  @Post('centre/:id/read')
  @Auth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Mark one entry of the authenticated user notification centre read',
    operationId: 'notificationsCentreMarkRead',
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'The user has no such entry' })
  async markRead(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number): Promise<void> {
    if (!(await this.centre.markRead(req.user.id, id))) throw new NotFoundException('Notification not found');
  }
}
