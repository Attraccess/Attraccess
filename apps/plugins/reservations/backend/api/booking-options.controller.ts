import { Auth, type AuthenticatedRequest, ResourceVisible } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Inject, Param, ParseIntPipe, Query, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { BookingOptionsService } from '../booking-options/booking-options.service';
import { ReservationError } from '../reservations/errors';
import { ReservationQueryService } from '../reservations/reservation-query.service';
import { type LocalDate, localDateText, parseLocalDate } from '../time/zone';
import { BookingDayDto, BookingMonthDto, BookingOptionsDto } from './dto.booking-options';
import { ApiReservationErrors, parseInteger, principalOf } from './support';

const MAX_DURATION_MINUTES = 10_080;
const RESOURCE_ID = { name: 'resourceId', type: Number } as const;
const DURATION = {
  name: 'durationMinutes',
  type: Number,
  description: 'Moved to the closest duration the resource allows',
} as const;
const RESERVATION = {
  name: 'reservationId',
  type: Number,
  required: false,
  description: 'Set to change this booking (holder or manager): its own time then counts as free',
} as const;

const iso = (date: Date) => date.toISOString();
const spanOf = ({ startTime, endTime }: { startTime: Date; endTime: Date | null }) => ({
  startTime: iso(startTime),
  endTime: endTime && iso(endTime),
});
const dateOrNull = (day: LocalDate | null) => (day ? localDateText(day) : null);

/** Free times for the booking dialogs. The readers get the same answers from the same service. */
@ApiTags('Reservations')
@Auth()
@Controller('reservations/resources/:resourceId/booking')
export class BookingOptionsController {
  constructor(
    @Inject(BookingOptionsService) private readonly options: BookingOptionsService,
    @Inject(ReservationQueryService) private readonly queries: ReservationQueryService,
  ) {}

  @Get('options')
  @ResourceVisible()
  @ApiOperation({ summary: 'Durations, suggested free times and the caller’s own bookings of a resource' })
  @ApiParam(RESOURCE_ID)
  @ApiQuery({ ...DURATION, required: false, description: `${DURATION.description}; default 1 hour` })
  @ApiQuery({
    name: 'date',
    type: String,
    required: false,
    example: '2026-06-01',
    description:
      'Only suggest times on this day (YYYY-MM-DD, plugin timezone): up to four, the earliest and the first from 12:00, 15:00 and 18:00 on. Without it the next free times over the coming days are suggested',
  })
  @ApiOkResponse({ type: BookingOptionsDto })
  @ApiReservationErrors({ badRequest: true, notFound: true })
  async getOptions(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query('durationMinutes') durationMinutes: string | undefined,
    @Query('date') date: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<BookingOptionsDto> {
    const actor = principalOf(request);
    const day = date === undefined || date === '' ? undefined : requireDay(date, 'date must be YYYY-MM-DD');
    const found = await this.options.options(actor, resourceId, parseDuration(durationMinutes), day);
    const { settings } = found;
    return {
      enabled: settings.enabled,
      timezone: found.timeZone,
      now: iso(found.now),
      today: localDateText(found.today),
      lastDay: localDateText(found.lastDay),
      canBook: found.canBook,
      approvalRequired: settings.approvalRequired,
      maxActiveBookingsPerUser: settings.maxActiveBookingsPerUser,
      ownBookings: await this.queries.present(actor, found.ownBookings),
      presetMinutes: found.presets,
      minDurationMinutes: settings.minDurationMinutes,
      maxDurationMinutes: settings.maxDurationMinutes,
      timeStepMinutes: settings.timeStepMinutes,
      durationMinutes: found.durationMinutes,
      suggestions: found.suggestions.map(({ kind, start }) => ({
        kind,
        startTime: iso(start),
        endTime: iso(new Date(start.getTime() + found.durationMinutes * 60_000)),
      })),
      preselected: found.preselected,
      maintenance: found.maintenance.map(spanOf),
    };
  }

  @Get('month')
  @ResourceVisible()
  @ApiOperation({ summary: 'How much of each day of a month is still free for a duration' })
  @ApiParam(RESOURCE_ID)
  @ApiQuery({ name: 'month', type: String, example: '2026-06' })
  @ApiQuery(DURATION)
  @ApiQuery(RESERVATION)
  @ApiOkResponse({ type: BookingMonthDto })
  @ApiReservationErrors({ badRequest: true, notFound: true })
  async getMonth(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query('month') month: string | undefined,
    @Query('durationMinutes') durationMinutes: string | undefined,
    @Query('reservationId') reservationId: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<BookingMonthDto> {
    const first = requireDay(`${month ?? ''}-01`, 'month must be YYYY-MM');
    const found = await this.options.month(principalOf(request), resourceId, {
      year: first.year,
      month: first.month,
      durationMinutes: requireDuration(durationMinutes),
      reservationId: parseInteger(reservationId, 'reservationId'),
    });
    return {
      today: localDateText(found.today),
      lastDay: localDateText(found.lastDay),
      days: found.days.map(({ day, mark }) => ({ date: localDateText(day), mark })),
    };
  }

  @Get('day')
  @ResourceVisible()
  @ApiOperation({
    summary: 'One day as a bar of free and taken times, with the free start closest to a wanted time',
    description: 'Covers the opening hours of the day, or the whole day when the resource has none.',
  })
  @ApiParam(RESOURCE_ID)
  @ApiQuery({ name: 'date', type: String, example: '2026-06-01' })
  @ApiQuery(DURATION)
  @ApiQuery({ name: 'near', type: String, required: false, example: '14:30', description: 'Default 12:00' })
  @ApiQuery(RESERVATION)
  @ApiOkResponse({ type: BookingDayDto })
  @ApiReservationErrors({ badRequest: true, notFound: true })
  async getDay(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query('date') date: string | undefined,
    @Query('durationMinutes') durationMinutes: string | undefined,
    @Query('near') near: string | undefined,
    @Query('reservationId') reservationId: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<BookingDayDto> {
    const plan = await this.options.day(principalOf(request), resourceId, {
      day: requireDay(date ?? '', 'date must be YYYY-MM-DD'),
      durationMinutes: requireDuration(durationMinutes),
      nearMinutes: parseLocalTime(near),
      reservationId: parseInteger(reservationId, 'reservationId'),
    });
    return {
      date: localDateText(plan.day),
      today: localDateText(plan.today),
      lastDay: localDateText(plan.lastDay),
      previousDay: dateOrNull(plan.previousDay),
      nextDay: dateOrNull(plan.nextDay),
      barStart: iso(plan.bar.start),
      barEnd: iso(plan.bar.end),
      segments: plan.segments.map(({ start, end, kind }) => ({ startTime: iso(start), endTime: iso(end), kind })),
      maintenance: plan.maintenance.map(spanOf),
      durationMinutes: plan.durationMinutes,
      starts: plan.starts.map(iso),
      startTime: plan.start && iso(plan.start),
      shorterMinutes: plan.shorterMinutes,
      longerMinutes: plan.longerMinutes,
      longestMinutes: plan.longestMinutes,
    };
  }
}

function requireDay(text: string, message: string): LocalDate {
  const day = parseLocalDate(text);
  if (!day || day.year < 2000 || day.year > 2200) throw new ReservationError('INVALID_RANGE', message);
  return day;
}

function parseDuration(value: string | undefined): number | undefined {
  const minutes = parseInteger(value, 'durationMinutes');
  if (minutes !== undefined && (minutes < 1 || minutes > MAX_DURATION_MINUTES)) {
    throw new ReservationError('INVALID_RANGE', `durationMinutes must be between 1 and ${MAX_DURATION_MINUTES}`);
  }
  return minutes;
}

function requireDuration(value: string | undefined): number {
  const minutes = parseDuration(value);
  if (minutes === undefined) throw new ReservationError('INVALID_RANGE', 'durationMinutes is required');
  return minutes;
}

/** `14:30` as minutes since midnight. */
function parseLocalTime(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new ReservationError('INVALID_RANGE', 'near must be HH:mm');
  return Number(match[1]) * 60 + Number(match[2]);
}
