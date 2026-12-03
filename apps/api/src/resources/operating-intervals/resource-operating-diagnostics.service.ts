// Diagnostics over the authoritative machine operating timeline (ATT-1024).
// All views are derived directly from `resource_operating_interval` rows; there are no persisted
// aggregates yet, so verification recomputes derived durations from the timeline and compares.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import type { ListSort, OperatingTransitionSortField } from '@attraccess/application-models';

import { Inject, Injectable } from '@nestjs/common';

import {
  OperatingDataQualityFailureKind,
  OperatingMetricsRecorder,
} from '../../metrics/instrumentation/operating/operating.helper';

import {
  OperatingDataQualityIssueDto,
  OperatingDataQualityReportDto,
  OperatingStateDto,
  OperatingTimelineVerificationDto,
  OperatingTransitionDto,
  OperatingTransitionPageDto,
} from './dtos/operating-diagnostics-response.dto';

import { verifyTimeline as verifyTimelineImplementation } from './operating-timeline-verification';

import { OPERATING_TIMELINE_STORE, OperatingTimelineStore } from './operating-timeline.port';

import { ResourceOperatingAttributionService } from './resource-operating-attribution.service';

/** A resource with tracking configured but no transition for this long is reported as stale. */
export const STALE_SIGNAL_DAYS = 7;

export const DAY_MS = 24 * 60 * 60_000;

export const SAMPLE_LIMIT = 10;

export const TRACKING_NODE_TYPES = [
  ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_OPERATING,
  ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_IDLE,
];

@Injectable()
export class ResourceOperatingDiagnosticsService {
  constructor(
    @Inject(OPERATING_TIMELINE_STORE) private readonly timeline: OperatingTimelineStore,
    private readonly attributionService: ResourceOperatingAttributionService,
    private readonly operatingMetrics: OperatingMetricsRecorder,
  ) {}

  async getCurrentState(resourceId: number): Promise<OperatingStateDto> {
    const { open: openInterval, latest } = await this.timeline.findCurrentState(resourceId);

    return {
      state: openInterval ? 'operating' : 'idle',
      openInterval: openInterval ? { id: openInterval.id, startTime: openInterval.startTime } : null,
      lastTransitionAt: latest ? (openInterval ? latest.startTime : (latest.endTime ?? latest.startTime)) : null,
    };
  }

  /**
   * Transition history derived directly from the authoritative interval rows: every interval
   * contributes an `operating` transition at its start and, once closed, an `idle` transition at
   * its end. Pagination is over interval rows, so a page holds up to `2 * limit` transitions.
   */
  async getTransitionHistory(
    resourceId: number,
    page: number,
    limit: number,
    sort: ListSort<OperatingTransitionSortField> = {},
  ): Promise<OperatingTransitionPageDto> {
    const { intervals, total: totalIntervals } = await this.timeline.pageIntervals(resourceId, page, limit, sort);

    const items: OperatingTransitionDto[] = intervals.flatMap((interval) => {
      const transitions: OperatingTransitionDto[] = [
        {
          timestamp: interval.startTime,
          state: 'operating',
          intervalId: interval.id,
          source: 'flow-signal',
          flowNodeId: interval.startFlowNodeId ?? null,
          flowRunId: interval.startFlowRunId ?? null,
        },
      ];
      if (interval.endTime) {
        transitions.unshift({
          timestamp: interval.endTime,
          state: 'idle',
          intervalId: interval.id,
          source: 'flow-signal',
          flowNodeId: interval.endFlowNodeId ?? null,
          flowRunId: interval.endFlowRunId ?? null,
        });
      }
      return transitions;
    });
    // Interval rows come in start order, but a row's idle transition precedes the next row's operating transition
    // only by row order — sort the derived page to keep the timestamps in the page's direction (newest first by default).
    const sign = sort.sortBy && sort.sortDirection !== 'desc' ? 1 : -1;
    items.sort((left, right) => sign * (left.timestamp.getTime() - right.timestamp.getTime()));

    return { items, totalIntervals, page, limit };
  }

  async getDataQualityReport(resourceId: number, to = new Date()): Promise<OperatingDataQualityReportDto> {
    const from = new Date(to.getTime() - STALE_SIGNAL_DAYS * DAY_MS);
    const [trackingNodes, intervals, openCount] = await Promise.all([
      this.timeline.countTrackingNodes(resourceId, TRACKING_NODE_TYPES),
      this.timeline.findIntervalsActiveSince(resourceId, from),
      this.timeline.countOpenIntervals(resourceId),
    ]);
    const trackingConfigured = trackingNodes > 0;

    const issues: (OperatingDataQualityIssueDto & { kind: OperatingDataQualityFailureKind })[] = [];

    // An interval opened before the window and still running is a live signal, not a stale one.
    if (trackingConfigured && intervals.length === 0 && openCount === 0) {
      issues.push({
        kind: 'stale-signal',
        count: 1,
        message: `Operating tracking is configured but no transition was recorded in the last ${STALE_SIGNAL_DAYS} days`,
        intervalIds: [],
      });
    }

    const overlapping = intervals.filter(
      (interval, index) => index > 0 && interval.startTime < (intervals[index - 1].endTime ?? interval.startTime),
    );
    if (overlapping.length > 0) {
      issues.push({
        kind: 'overlapping-intervals',
        count: overlapping.length,
        message: 'Intervals overlap: a transition arrived out of order or was duplicated',
        intervalIds: overlapping.slice(0, SAMPLE_LIMIT).map((interval) => interval.id),
      });
    }

    const negative = intervals.filter(
      (interval) => interval.endTime !== null && interval.endTime <= interval.startTime,
    );
    if (negative.length > 0) {
      issues.push({
        kind: 'negative-duration',
        count: negative.length,
        message: 'Closed intervals whose end is not after their start',
        intervalIds: negative.slice(0, SAMPLE_LIMIT).map((interval) => interval.id),
      });
    }

    if (openCount > 1) {
      issues.push({
        kind: 'multiple-open-intervals',
        count: openCount,
        message: 'More than one open interval exists although the unique index allows only one',
        intervalIds: [],
      });
    }

    for (const issue of issues) {
      this.operatingMetrics.recordDataQualityFailures(issue.kind, issue.count);
    }

    return { from, to, trackingConfigured, issues };
  }

  /**
   * Recomputes operating duration directly from the authoritative interval rows for [from, to] and
   * compares it against the derived attribution view. There are no persisted aggregates yet
   * (ATT-1024 keeps views derived), so verification covers the derived view; the response says so.
   */
  async verifyTimeline(resourceId: number, from: Date, to: Date): Promise<OperatingTimelineVerificationDto> {
    const getContextOwner = () => this;
    return verifyTimelineImplementation(
      {
        timeline: getContextOwner().timeline,
        attributionService: getContextOwner().attributionService,
      },
      resourceId,
      from,
      to,
    );
  }
}
