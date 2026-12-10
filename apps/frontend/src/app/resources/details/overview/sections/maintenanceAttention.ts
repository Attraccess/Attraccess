import type { ResourceMaintenance, ResourceMaintenanceSchedule } from '@attraccess/react-query-client';
import type { SectionAttentionItem } from '../model/types';

/** How far ahead a planned maintenance counts as needing attention. */
export const UPCOMING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

interface MaintenanceFacts {
  requests: Array<{ id: number; reason?: string | null }>;
  upcoming: ResourceMaintenance[];
  schedules: ResourceMaintenanceSchedule[];
  now: Date;
}

interface Wording {
  t: (key: string, params?: Record<string, string | number>) => string;
  formatDate: (date: string, fallback: string) => string;
  /** The maintenance tab, where every item is dealt with. */
  href: string;
}

export function maintenanceAttention(
  facts: MaintenanceFacts,
  { t, formatDate, href }: Wording,
): SectionAttentionItem[] {
  const requests: SectionAttentionItem[] = facts.requests.map((request) => ({
    id: `request-${request.id}`,
    severity: 'warning',
    title: t('maintenance.requestTitle'),
    detail: request.reason || undefined,
    action: { label: t('maintenance.requestAction'), href },
  }));

  const upcoming: SectionAttentionItem[] = facts.upcoming
    .filter((maintenance) => +new Date(maintenance.startTime) - +facts.now <= UPCOMING_WINDOW_MS)
    .map((maintenance) => ({
      id: `upcoming-${maintenance.id}`,
      severity: 'accent',
      title: t('maintenance.upcomingTitle', { date: formatDate(String(maintenance.startTime), '') }),
      detail: maintenance.reason || undefined,
      action: { label: t('maintenance.upcomingAction'), href },
    }));

  const due: SectionAttentionItem[] = facts.schedules
    .filter((schedule) => (schedule.progress?.ratio ?? 0) >= 1)
    .map((schedule) => ({
      id: `schedule-${schedule.id}`,
      severity: 'danger',
      title: t('maintenance.dueTitle', { name: schedule.name ?? t('maintenance.scheduleUnnamed') }),
      detail: t('maintenance.dueDetail', { percent: Math.round((schedule.progress?.ratio ?? 0) * 100) }),
      action: { label: t('maintenance.dueAction'), href },
    }));

  return [...due, ...requests, ...upcoming];
}
