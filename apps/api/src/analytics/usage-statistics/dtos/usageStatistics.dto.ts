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
  @ApiProperty({ description: 'Resources with at least one session' })
  resourcesUsed!: number;

  @ApiProperty({ description: 'Days on which a session started' })
  activeDays!: number;

  @ApiProperty()
  longestSessionMinutes!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'People whose first ever session on the counted resources started in the range, whatever its length;' +
      ' null when people are selected',
  })
  newcomers!: number | null;

  @ApiProperty({ description: 'Introductions given' })
  introductions!: number;

  @ApiProperty({ description: 'Sessions supervised' })
  supervisedSessions!: number;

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

  @ApiProperty({ description: 'Different resources used' })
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

  @ApiProperty({ description: 'People who used the resource' })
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

/** Everything is rounded and there are no totals, so that comparing two ranges does not reveal single sessions. */
export class CommunityComparisonDto {
  @ApiProperty({
    description: 'People with at least one session, the person compared included, rounded down to a multiple of 5',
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

export class UsageStatisticsDto {
  @ApiProperty({ type: UsageStatisticsSummaryDto })
  summary!: UsageStatisticsSummaryDto;

  @ApiProperty({
    type: [MemberUsageStatisticsDto],
    description: 'Most hours first. Selected people without a session are listed with zeros, deleted accounts never.',
  })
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

  @ApiProperty({
    type: CommunityComparisonDto,
    nullable: true,
    description:
      'How the one selected person compares with everybody else. Null with another selection, with a resource,' +
      ' group or session length filter, when less than 28 days of the range have passed, or when fewer than 5 others were active.',
  })
  community!: CommunityComparisonDto | null;
}

export class UsageOverviewResourceDto {
  @ApiProperty()
  resourceId!: number;

  @ApiProperty()
  resourceName!: string;

  @ApiProperty()
  minutes!: number;
}

export class UsageOverviewDto {
  @ApiProperty({ type: UsageStatisticsPeriodDto, description: 'Finished sessions that started today' })
  today!: UsageStatisticsPeriodDto;

  @ApiProperty({ type: UsageStatisticsPeriodDto, description: 'Finished sessions that started this calendar year' })
  year!: UsageStatisticsPeriodDto;

  @ApiProperty({ type: [UsageOverviewResourceDto], description: 'The resources with the most hours this year' })
  topResources!: UsageOverviewResourceDto[];
}
