import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, HttpCode, Inject, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { BookingOptionsService } from '../booking-options/booking-options.service';
import { ReservationChangeService } from '../reservations/change.service';
import { BOOKING_CONFLICT_CODES } from '../reservations/errors';
import { ReservationQueryService } from '../reservations/reservation-query.service';
import { ReservationService } from '../reservations/reservation.service';
import type { ReservationRow } from '../storage/reservation-table';
import { ChangeDecisionBody, ChangeReservationBody, WithdrawChangeBody } from './dto.request';
import { ReservationDto } from './dto.response';
import { withNearestFree } from './nearest-free';
import { validated } from './pipes';
import { ApiReservationErrors, principalOf } from './support';

const RESERVATION_ID = { name: 'id', type: Number, description: 'Reservation id' } as const;
const CHANGE_CONFLICTS = [...BOOKING_CONFLICT_CODES, 'NOT_CHANGEABLE', 'ALREADY_STARTED', 'CHANGED_MEANWHILE'];

@ApiTags('Reservations')
@Auth()
@Controller('reservations')
export class ReservationChangesController {
  constructor(
    @Inject(ReservationChangeService) private readonly changes: ReservationChangeService,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(ReservationQueryService) private readonly queries: ReservationQueryService,
    @Inject(BookingOptionsService) private readonly options: BookingOptionsService,
  ) {}

  @Patch(':id')
  @ApiOperation({
    summary: 'Change the time or the note of a booking (holder or manager)',
    description:
      'Keeps the booking and its id. The new time follows the rules of a new booking; the start is not checked again when it stays. Of a running booking only the end can change. On a resource that requires approval, the holder’s later or longer time for a confirmed booking becomes a change request: the booking keeps its time, `change` carries the requested one, and both are taken until a manager decides. Shortening and changes by a manager of someone else’s booking apply at once.',
  })
  @ApiParam(RESERVATION_ID)
  @ApiBody({ type: ChangeReservationBody })
  @ApiOkResponse({ type: ReservationDto })
  @ApiReservationErrors({ badRequest: true, notFound: true, conflict: CHANGE_CONFLICTS })
  async change(
    @Param('id', ParseIntPipe) id: number,
    @Body(validated(ChangeReservationBody)) body: ChangeReservationBody,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReservationDto> {
    const actor = principalOf(request);
    const startTime = dateOf(body.startTime);
    const endTime = dateOf(body.endTime);
    const { note } = body;
    const durationMinutes = body.durationMinutes ?? undefined;
    const work = () => this.changes.change(actor, id, { startTime, endTime, durationMinutes, note });
    return this.present(
      actor,
      await withNearestFree(work, async () => {
        const { reservation } = await this.reservations.getForActor(actor, id);
        const start = startTime ?? reservation.startTime;
        const end = endTime ?? new Date(start.getTime() + (durationMinutes ?? minutesOf(reservation)) * 60_000);
        const minutes = minutesOf({ startTime: start, endTime: end });
        const query = { start, durationMinutes: minutes, reservationId: id };
        const nearest = await this.options.nearest(actor, reservation.resourceId, query);
        return nearest && { startTime: nearest, durationMinutes: minutes };
      }),
    );
  }

  @Post(':id/change/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve the requested new time: the booking moves there (manager)' })
  @ApiParam(RESERVATION_ID)
  @ApiBody({ type: ChangeDecisionBody, required: false })
  @ApiOkResponse({ type: ReservationDto })
  @ApiReservationErrors({
    notFound: true,
    forbidden: true,
    conflict: ['NO_OPEN_CHANGE', 'CHANGED_MEANWHILE', 'ALREADY_STARTED', 'OVERLAP', 'OWN_OVERLAP', 'MAINTENANCE'],
  })
  async approve(
    @Param('id', ParseIntPipe) id: number,
    @Body(validated(ChangeDecisionBody)) body: ChangeDecisionBody | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReservationDto> {
    const actor = principalOf(request);
    return this.present(actor, await this.changes.approve(actor, id, body));
  }

  @Post(':id/change/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject the requested new time: the booking stays as it is (manager)' })
  @ApiParam(RESERVATION_ID)
  @ApiBody({ type: ChangeDecisionBody, required: false })
  @ApiOkResponse({ type: ReservationDto })
  @ApiReservationErrors({ notFound: true, forbidden: true, conflict: ['NO_OPEN_CHANGE', 'CHANGED_MEANWHILE'] })
  async reject(
    @Param('id', ParseIntPipe) id: number,
    @Body(validated(ChangeDecisionBody)) body: ChangeDecisionBody | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReservationDto> {
    const actor = principalOf(request);
    return this.present(actor, await this.changes.reject(actor, id, body));
  }

  @Post(':id/change/withdraw')
  @HttpCode(200)
  @ApiOperation({ summary: 'Take the requested new time back: the booking stays as it is (holder)' })
  @ApiParam(RESERVATION_ID)
  @ApiBody({ type: WithdrawChangeBody, required: false })
  @ApiOkResponse({ type: ReservationDto })
  @ApiReservationErrors({ notFound: true, forbidden: true, conflict: ['NO_OPEN_CHANGE', 'CHANGED_MEANWHILE'] })
  async withdraw(
    @Param('id', ParseIntPipe) id: number,
    @Body(validated(WithdrawChangeBody)) body: WithdrawChangeBody | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReservationDto> {
    const actor = principalOf(request);
    return this.present(actor, await this.changes.withdraw(actor, id, body?.changeId));
  }

  private async present(actor: ReturnType<typeof principalOf>, row: ReservationRow): Promise<ReservationDto> {
    return (await this.queries.present(actor, [row]))[0];
  }
}

/** Like every optional field, null counts as left out. */
const dateOf = (text: string | null | undefined) => (text ? new Date(text) : undefined);

const minutesOf = ({ startTime, endTime }: { startTime: Date; endTime: Date }) =>
  Math.max(1, Math.round((endTime.getTime() - startTime.getTime()) / 60_000));
