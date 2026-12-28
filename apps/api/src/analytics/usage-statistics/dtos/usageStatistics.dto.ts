import { ApiProperty } from '@nestjs/swagger';
import { UserSummaryDto } from '../../../users-and-auth/users/dtos/paginatedUsersResponse.dto';

export class UsageStatisticsPeriodDto {
  @ApiProperty({ description: 'Finished sessions that started in the range' })
  sessions!: number;

  @ApiProperty({ description: 'Duration of these sessions added up (minutes)' })
  minutes!: number;

  @ApiProperty({ description: 'People with at least one session' })
  activeMembers!: number;
}

export class UsageStatisticsSummaryDto extends UsageStatisticsPeriodDto {
  @ApiProperty({ description: 'Machines with at least one session' })
  resourcesUsed!: number;

  @ApiProperty({ description: 'People whose first ever session started in the range' })
  newcomers!: number;

  @ApiProperty({ description: 'Introductions given' })
  introductions!: number;

  @ApiProperty({ description: 'Maintenances finished' })
  maintenances!: number;

  @ApiProperty({ type: UsageStatisticsPeriodDto, description: 'The equally long range right before' })
  previous!: UsageStatisticsPeriodDto;
}

export class MemberUsageStatisticsDto {
  @ApiProperty({ type: UserSummaryDto })
  user!: UserSummaryDto;

  @ApiProperty()
  sessions!: number;

  @ApiProperty()
  minutes!: number;

  @ApiProperty({ description: 'Days on which a session started' })
  activeDays!: number;

  @ApiProperty({ description: 'Different machines used' })
  resourcesUsed!: number;

  @ApiProperty()
  longestSessionMinutes!: number;
}

export class HelperStatisticsDto {
  @ApiProperty({ type: UserSummaryDto })
  user!: UserSummaryDto;

  @ApiProperty({ description: 'Introductions given' })
  introductions!: number;

  @ApiProperty({ description: 'Sessions supervised' })
  supervisedSessions!: number;

  @ApiProperty({ description: 'Maintenances finished' })
  maintenances!: number;
}

export class LongestSessionDto {
  @ApiProperty({ type: UserSummaryDto })
  user!: UserSummaryDto;

  @ApiProperty()
  resourceId!: number;

  @ApiProperty()
  resourceName!: string;

  @ApiProperty()
  startTime!: Date;

  @ApiProperty()
  minutes!: number;
}

export class ResourceUsageStatisticsDto {
  @ApiProperty()
  resourceId!: number;

  @ApiProperty()
  resourceName!: string;

  @ApiProperty()
  sessions!: number;

  @ApiProperty()
  minutes!: number;

  @ApiProperty({ description: 'People who used the machine' })
  members!: number;

  @ApiProperty()
  longestSessionMinutes!: number;
}

export class MonthlyUsageStatisticsDto {
  @ApiProperty({ example: '2026-01' })
  month!: string;

  @ApiProperty()
  sessions!: number;

  @ApiProperty()
  minutes!: number;
}

export class WeekdayHourStatisticsDto {
  @ApiProperty({ description: '1 (Monday) to 7 (Sunday)' })
  weekday!: number;

  @ApiProperty({ description: '0 to 23' })
  hour!: number;

  @ApiProperty({ description: 'Sessions that started in this hour' })
  sessions!: number;
}

export class UsageStatisticsDto {
  @ApiProperty({ type: UsageStatisticsSummaryDto })
  summary!: UsageStatisticsSummaryDto;

  @ApiProperty({ type: [MemberUsageStatisticsDto], description: 'Most hours first. Deleted accounts are left out.' })
  members!: MemberUsageStatisticsDto[];

  @ApiProperty({ type: [HelperStatisticsDto], description: 'People who gave introductions, supervised or maintained' })
  helpers!: HelperStatisticsDto[];

  @ApiProperty({ type: [LongestSessionDto], description: 'The longest sessions, longest first' })
  longestSessions!: LongestSessionDto[];

  @ApiProperty({ type: [ResourceUsageStatisticsDto], description: 'Most hours first' })
  resources!: ResourceUsageStatisticsDto[];

  @ApiProperty({ type: [MonthlyUsageStatisticsDto], description: 'Every month of the range, also empty ones' })
  months!: MonthlyUsageStatisticsDto[];

  @ApiProperty({ type: [WeekdayHourStatisticsDto], description: 'Only hours with a session' })
  weekdayHours!: WeekdayHourStatisticsDto[];
}

export class MyResourceStatisticsDto {
  @ApiProperty()
  resourceId!: number;

  @ApiProperty()
  resourceName!: string;

  @ApiProperty()
  sessions!: number;

  @ApiProperty()
  minutes!: number;
}

/** Everything is rounded and there are no totals, so that comparing two ranges does not reveal single sessions. */
export class CommunityComparisonDto {
  @ApiProperty({
    description: 'People with at least one session, the caller included, rounded down to a multiple of 5',
  })
  activeMembersAtLeast!: number;

  @ApiProperty({ description: 'Median sessions per active person, rounded' })
  medianSessions!: number;

  @ApiProperty({ description: 'Median minutes per active person, rounded to full hours' })
  medianMinutes!: number;

  @ApiProperty({ description: 'Share of the other active people with fewer sessions (0 to 100, in steps of 10)' })
  moreSessionsThanPercent!: number;

  @ApiProperty({ description: 'Share of the other active people with fewer minutes (0 to 100, in steps of 10)' })
  moreMinutesThanPercent!: number;
}

/** Holds the caller's own data and figures of the whole community, never data of another person. */
export class MyUsageStatisticsDto {
  @ApiProperty()
  sessions!: number;

  @ApiProperty()
  minutes!: number;

  @ApiProperty({ description: 'Days on which a session started' })
  activeDays!: number;

  @ApiProperty()
  longestSessionMinutes!: number;

  @ApiProperty({ type: [MyResourceStatisticsDto], description: 'Machines the caller used, most hours first' })
  resources!: MyResourceStatisticsDto[];

  @ApiProperty({ type: [MonthlyUsageStatisticsDto], description: 'Every month of the range, also empty ones' })
  months!: MonthlyUsageStatisticsDto[];

  @ApiProperty({
    type: CommunityComparisonDto,
    nullable: true,
    description: 'Null when the range is too short or too few people were active to keep them anonymous',
  })
  community!: CommunityComparisonDto | null;
}

export class UsageOverviewDto {
  @ApiProperty({ type: UsageStatisticsPeriodDto, description: 'Finished sessions that started today' })
  today!: UsageStatisticsPeriodDto;

  @ApiProperty({ type: UsageStatisticsPeriodDto, description: 'Finished sessions that started this calendar year' })
  year!: UsageStatisticsPeriodDto;

  @ApiProperty({ type: [MyResourceStatisticsDto], description: 'The machines with the most hours this year' })
  topResources!: MyResourceStatisticsDto[];
}
