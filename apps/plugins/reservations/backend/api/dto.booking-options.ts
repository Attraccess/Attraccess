import { ApiProperty } from '@nestjs/swagger';
import { BOOKING_CONFLICT_CODES, type BookingConflictCode } from '../reservations/errors';
import { MaintenanceSpanDto, ReservationDto } from './dto.response';

const DAY = { type: String, format: 'date', example: '2026-06-01', description: 'In the plugin timezone' } as const;
const TIME = { type: String, format: 'date-time', description: 'UTC' } as const;

export class BookingSuggestionDto {
  @ApiProperty(TIME)
  startTime!: string;

  @ApiProperty(TIME)
  endTime!: string;

  @ApiProperty({
    enum: ['next', 'laterToday', 'tomorrow', 'later', 'day'],
    description:
      'next: the next free time; laterToday: this evening; tomorrow; later: a following day; day: a time on the day asked for with `date`',
  })
  kind!: 'next' | 'laterToday' | 'tomorrow' | 'later' | 'day';
}

export class BookingPermissionDto {
  @ApiProperty({ type: Boolean })
  allowed!: boolean;

  @ApiProperty({
    enum: BOOKING_CONFLICT_CODES,
    nullable: true,
    description: 'Why not; USER_BOOKING_LIMIT when the caller already has the most bookings the resource allows',
  })
  reason!: BookingConflictCode | null;
}

/** What the first step of booking shows: durations, free times to pick with one tap, and the caller's own bookings. */
export class BookingOptionsDto {
  @ApiProperty({ type: Boolean, description: 'Whether the resource takes reservations' })
  enabled!: boolean;

  @ApiProperty({ type: String, example: 'Europe/Berlin' })
  timezone!: string;

  @ApiProperty(TIME)
  now!: string;

  @ApiProperty(DAY)
  today!: string;

  @ApiProperty({ ...DAY, description: 'The last day on which a booking may start, in the plugin timezone' })
  lastDay!: string;

  @ApiProperty({ type: () => BookingPermissionDto })
  canBook!: BookingPermissionDto;

  @ApiProperty({ type: Boolean })
  approvalRequired!: boolean;

  @ApiProperty({ type: Number, description: 'Most live bookings per person on this resource; 0 = unlimited' })
  maxActiveBookingsPerUser!: number;

  @ApiProperty({ type: () => [ReservationDto], description: 'The caller’s live bookings here, nearest first' })
  ownBookings!: ReservationDto[];

  @ApiProperty({ type: [Number], description: 'Up to four durations (minutes) to offer directly' })
  presetMinutes!: number[];

  @ApiProperty({ type: Number })
  minDurationMinutes!: number;

  @ApiProperty({ type: Number })
  maxDurationMinutes!: number;

  @ApiProperty({ type: Number })
  timeStepMinutes!: number;

  @ApiProperty({ type: Number, description: 'The duration the suggestions are for' })
  durationMinutes!: number;

  @ApiProperty({
    type: () => [BookingSuggestionDto],
    description:
      'Up to four free times; empty when none is free. With `date`: the earliest free time of that day and the first one from 12:00, 15:00 and 18:00 on',
  })
  suggestions!: BookingSuggestionDto[];

  @ApiProperty({ type: Number, description: 'Index of the suggestion to select first; -1 without suggestions' })
  preselected!: number;

  @ApiProperty({
    type: () => [MaintenanceSpanDto],
    description:
      'Maintenance from now to the last bookable day. Bookings may overlap it, it only warrants a warning; endTime null = no known end',
  })
  maintenance!: MaintenanceSpanDto[];
}

export class BookingMonthDayDto {
  @ApiProperty(DAY)
  date!: string;

  @ApiProperty({
    enum: ['none', 'some', 'mostly'],
    description:
      'Free start times for the duration: mostly = at least 60 % of the day’s possible starts, some = fewer, none = the day cannot be booked (full, closed, over, or too far ahead)',
  })
  mark!: 'none' | 'some' | 'mostly';
}

export class BookingMonthDto {
  @ApiProperty(DAY)
  today!: string;

  @ApiProperty(DAY)
  lastDay!: string;

  @ApiProperty({ type: () => [BookingMonthDayDto], description: 'Every day of the month' })
  days!: BookingMonthDayDto[];
}

export class BookingDaySegmentDto {
  @ApiProperty(TIME)
  startTime!: string;

  @ApiProperty(TIME)
  endTime!: string;

  @ApiProperty({
    enum: ['free', 'reserved', 'maintenance', 'unavailable', 'own'],
    description:
      'reserved: no free slot for the caller (with buffers); own: another booking of the caller; unavailable: closed, over, too soon or too far ahead',
  })
  kind!: 'free' | 'reserved' | 'maintenance' | 'unavailable' | 'own';
}

/** One day as a bar. Names are never part of it. */
export class BookingDayDto {
  @ApiProperty({ ...DAY, description: 'The shown day. For a running booking the day it ends on.' })
  date!: string;

  @ApiProperty(DAY)
  today!: string;

  @ApiProperty(DAY)
  lastDay!: string;

  @ApiProperty({ ...DAY, nullable: true, description: 'The open day before, null at the beginning' })
  previousDay!: string | null;

  @ApiProperty({ ...DAY, nullable: true, description: 'The next open day, null at the end' })
  nextDay!: string | null;

  @ApiProperty({ ...TIME, description: 'The bar starts here: the first opening, or midnight' })
  barStart!: string;

  @ApiProperty(TIME)
  barEnd!: string;

  @ApiProperty({ type: () => [BookingDaySegmentDto], description: 'Covers the bar without gaps' })
  segments!: BookingDaySegmentDto[];

  @ApiProperty({
    type: () => [MaintenanceSpanDto],
    description:
      'Maintenance overlapping the bar, or a booking of durationMinutes that starts on it. Times inside it can be booked, it only warrants a warning',
  })
  maintenance!: MaintenanceSpanDto[];

  @ApiProperty({ type: Number })
  durationMinutes!: number;

  @ApiProperty({ type: [String], description: 'Every free start of the day for this duration (UTC)' })
  starts!: string[];

  @ApiProperty({ ...TIME, nullable: true, description: 'The free start closest to the wanted time; null when none' })
  startTime!: string | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Next shorter duration that fits' })
  shorterMinutes!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Next longer duration that fits' })
  longerMinutes!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Longest duration from startTime' })
  longestMinutes!: number | null;
}
