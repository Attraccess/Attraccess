import type { TransactionScope } from '../../database/unit-of-work';

export const STATISTICS_VIEW_PERIODS = ['last30d', 'lastMonth', 'last12m', 'thisYear', 'lastYear', 'custom'] as const;
export type StatisticsViewPeriod = (typeof STATISTICS_VIEW_PERIODS)[number];

/** What a saved view keeps of the filters. Ids only, and a custom range as calendar days. */
export interface StatisticsViewFilters {
  period: StatisticsViewPeriod;
  start: string | null;
  end: string | null;
  userIds: number[];
  resourceIds: number[];
  groupId: number | null;
  maxSessionHours: number | null;
}

export interface StatisticsView {
  id: number;
  name: string;
  isStartView: boolean;
  filters: StatisticsViewFilters;
}

export type NewStatisticsView = Omit<StatisticsView, 'id'>;

/** Names that share this key count as the same name. The store keeps it under a unique index. */
export const statisticsViewNameKey = (name: string) => name.normalize('NFC').toLowerCase();

export const STATISTICS_VIEW_STORE = Symbol.for('attraccess.analytics.statistics-view-store');

/** Every method only reaches the views of `userId`. */
export interface StatisticsViewStore {
  list(userId: number, scope?: TransactionScope): Promise<StatisticsView[]>;
  /** Locks the user for the rest of the transaction, so that checks of names and counts stay true until the write. */
  listForUpdate(userId: number, scope: TransactionScope): Promise<StatisticsView[]>;
  create(userId: number, view: NewStatisticsView, scope: TransactionScope): Promise<StatisticsView>;
  /** Returns false when the user has no view with this id. */
  update(userId: number, view: StatisticsView, scope: TransactionScope): Promise<boolean>;
  clearStartView(userId: number, scope: TransactionScope): Promise<void>;
  /** Also removes the dashboard tile of the view. */
  delete(userId: number, id: number, scope: TransactionScope): Promise<boolean>;
}
