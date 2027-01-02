import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { resolveColumns } from '../export-config/csv';
import type { FieldDefinition } from '../export-config/csv';
import { ResourceUsageExport } from './index';

const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  fields: [] as FieldDefinition<unknown>[],
  items: [] as unknown[],
  totalCount: undefined as number | undefined,
  setOption: undefined as ((key: string, value: boolean) => void) | undefined,
}));
vi.mock('@attraccess/react-query-client', () => ({
  CsvExportType: { RESOURCE_USAGE_HOURS: 'resourceUsageHours' },
  AnalyticsService: {
    getResourceOperatingDurations: () => Object.assign(Promise.resolve({}), { cancel: vi.fn() }),
  },
  useGetResourceUsageHoursInDateRangeInfinite: () => ({
    data: { pages: [{ data: state.rows, total: state.rows.length }] },
    status: 'success',
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('../export-config', () => ({
  CsvExportConfigContent: (props: {
    fields: FieldDefinition<unknown>[];
    items: unknown[];
    totalCount?: number;
    setOption: (key: string, value: boolean) => void;
  }) => {
    state.fields = props.fields;
    state.items = props.items;
    state.totalCount = props.totalCount;
    state.setOption = props.setOption;
    return <div data-testid="export-config" />;
  },
}));
let testClient: QueryClient;
beforeEach(() => {
  testClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

it('offers email, external identifier, notes and resource metadata fields', async () => {
  state.rows = [
    {
      id: 11,
      resourceId: 7,
      resource: { id: 7, name: 'Lathe', metadata: { costCenter: '4711', tags: ['a', 'b'] } },
      user: { id: 3, username: 'Alice', externalIdentifier: 'EXT-3' },
      userEmail: 'alice@example.com',
      supervisorEmail: 'mentor@example.com',
      startTime: '2026-09-01T10:00:00Z',
      endTime: '2026-09-01T11:00:00Z',
      usageInMinutes: 60,
      startNotes: 'Prepare',
      endNotes: 'Clean',
      supervisorUserId: 9,
      supervisorUser: { username: 'Mentor' },
    },
    { id: 12, resourceId: 7, resource: { id: 7, name: 'Lathe', metadata: null }, user: { id: 4 }, usageInMinutes: 1 },
  ];
  render(
    <QueryClientProvider client={testClient}>
      <ResourceUsageExport start={new Date('2026-09-01T00:00:00Z')} end={new Date('2026-09-02T00:00:00Z')} />
    </QueryClientProvider>,
  );
  await screen.findByTestId('export-config');
  await waitFor(() => expect(state.fields.some((c) => c.key === 'resourceMetadata.costCenter')).toBe(true));
  const values = (key: string) => {
    const column = state.fields.find((c) => c.key === key);
    return state.items.map((row) => column?.getter(row as never));
  };
  expect(values('userEmail')).toEqual(['alice@example.com', '']);
  expect(values('userExternalIdentifier')).toEqual(['EXT-3', '']);
  expect(values('supervisorEmail')).toEqual(['mentor@example.com', '']);
  expect(values('startNotes')).toEqual(['Prepare', '']);
  expect(values('resourceMetadata.costCenter')).toEqual(['4711', '']);
  expect(values('resourceMetadata.tags')).toEqual(['["a","b"]', '']);
  expect(state.fields.find((c) => c.key === 'resourceMetadata.costCenter')?.label).toBe(
    'Resource metadata: costCenter',
  );
  // existing keys stay stable because templates reference them
  expect(state.fields.slice(0, 19).map((c) => c.key)).toEqual([
    'resourceId',
    'resourceName',
    'userId',
    'username',
    'userDisplayName',
    'startTimeISO',
    'startTime',
    'endTimeISO',
    'endTime',
    'usageInMinutes',
    'usageInHours',
    'sessionDurationMs',
    'operatingDurationMs',
    'durationStatus',
    'startNotes',
    'endNotes',
    'supervisorId',
    'supervisorUsername',
    'supervisorDisplayName',
  ]);
});

// Only a split creates a continuation; moving the whole session keeps one record.
it.each([
  ['en', 'Continued from Session ID (split)'],
  ['de', 'Fortsetzung von Sitzungs-ID (Aufteilung)'],
] as const)('names the field of the previous part after the split in %s', async (language, label) => {
  useTranslationState.setState({ language });
  state.rows = [{ id: 12, resourceId: 7, previousUsageId: 11, user: { id: 4 }, usageInMinutes: 1 }];
  render(
    <QueryClientProvider client={testClient}>
      <ResourceUsageExport start={new Date('2026-09-01T00:00:00Z')} end={new Date('2026-09-02T00:00:00Z')} />
    </QueryClientProvider>,
  );
  await screen.findByTestId('export-config');

  const column = state.fields.find((c) => c.key === 'previousUsageId');
  expect(column?.label).toBe(label);
  expect(state.items.map((row) => column?.getter(row as never))).toEqual([11]);
});

function renderExport() {
  render(
    <QueryClientProvider client={testClient}>
      <ResourceUsageExport start={new Date('2026-09-01T00:00:00Z')} end={new Date('2026-09-02T00:00:00Z')} />
    </QueryClientProvider>,
  );
  return screen.findByTestId('export-config');
}

function setGrouped(value: boolean) {
  act(() => state.setOption?.('groupByUserAndResource', value));
}

it('groups the rows by user and resource while the option is ticked', async () => {
  const lathe = { id: 7, name: 'Lathe' };
  const mill = { id: 8, name: 'Mill' };
  const alice = { id: 3, username: 'alice' };
  const bob = { id: 4, username: 'bob' };
  const row = (id: number, resource: typeof lathe, user: typeof alice, minutes: number, previousUsageId?: number) => ({
    id,
    resourceId: resource.id,
    resource,
    userId: user.id,
    user,
    startTime: `2026-09-01T0${id}:00:00Z`,
    endTime: `2026-09-01T0${id}:${String(minutes).padStart(2, '0')}:00Z`,
    usageInMinutes: minutes,
    previousUsageId,
  });
  state.rows = [
    row(1, mill, bob, 30),
    row(2, lathe, alice, 10),
    row(3, lathe, alice, 20, 2),
    { ...row(4, lathe, bob, 5), endTime: null },
    row(5, mill, alice, 15),
    row(6, lathe, alice, 25),
  ];
  await renderExport();
  expect(state.items).toHaveLength(6);
  expect(state.totalCount).toBe(6);
  const perSessionKeys = state.fields.map((c) => c.key);

  setGrouped(true);

  const value = (key: string) => {
    const column = state.fields.find((c) => c.key === key);
    return state.items.map((item) => column?.getter(item as never));
  };
  expect(state.items).toHaveLength(4);
  // the API counts sessions, the preview counts groups
  expect(state.totalCount).toBeUndefined();
  expect(value('resourceName')).toEqual(['Lathe', 'Lathe', 'Mill', 'Mill']);
  expect(value('username')).toEqual(['alice', 'bob', 'alice', 'bob']);
  expect(value('sessionCount')).toEqual([2, 1, 1, 1]);
  expect(value('usageInMinutes')).toEqual(['55', '5', '15', '30']);
  // bob's lathe session is still open, so it runs to the range end (20 h) and has no last end
  expect(value('sessionDurationMs')).toEqual([55 * 60_000, 20 * 60 * 60_000, 15 * 60_000, 30 * 60_000]);
  expect(value('firstStartTimeISO')[0]).toBe('2026-09-01T02:00:00Z');
  expect(value('lastEndTimeISO')).toEqual(['2026-09-01T06:25:00Z', '', '2026-09-01T05:15:00Z', '2026-09-01T01:30:00Z']);
  const perSessionOnly = [
    'startTimeISO',
    'startTime',
    'endTimeISO',
    'endTime',
    'startNotes',
    'endNotes',
    'supervisorId',
    'supervisorUsername',
    'supervisorDisplayName',
    'sessionId',
    'previousUsageId',
    'supervisorEmail',
  ];
  // every per-session field that is not session-specific must also exist when grouped, with the same key
  expect(state.fields.map((c) => c.key)).toEqual([
    'resourceId',
    'resourceName',
    'userId',
    'username',
    'userDisplayName',
    'sessionCount',
    'firstStartTimeISO',
    'lastEndTimeISO',
    'usageInMinutes',
    'usageInHours',
    'sessionDurationMs',
    'operatingDurationMs',
    'durationStatus',
    'userEmail',
    'userExternalIdentifier',
  ]);
  expect(perSessionKeys.filter((key) => !perSessionOnly.includes(key)).sort()).toEqual(
    state.fields
      .map((c) => c.key)
      .filter((key) => !['sessionCount', 'firstStartTimeISO', 'lastEndTimeISO'].includes(key))
      .sort(),
  );
  expect(state.fields.filter((c) => c.selectedByDefault).map((c) => c.key)).toEqual([
    'resourceId',
    'resourceName',
    'userId',
    'username',
    'sessionCount',
    'usageInHours',
    'sessionDurationMs',
    'operatingDurationMs',
    'durationStatus',
  ]);
  const [startColumn] = resolveColumns(
    [{ uid: 'col-start', type: 'field', fieldKey: 'startTimeISO', header: '' }],
    state.fields,
  );
  expect(startColumn.isAvailable).toBe(false);

  setGrouped(false);

  expect(state.items).toHaveLength(6);
  expect(state.fields.some((c) => c.key === 'startTimeISO')).toBe(true);
});

it.each([
  [
    'en',
    [
      'Sessions',
      'First Start Time (ISO)',
      'Last End Time (ISO)',
      'Total Session Duration (ms)',
      'Total Operating Duration (ms)',
    ],
  ],
  [
    'de',
    [
      'Sitzungen',
      'Erste Startzeit (ISO)',
      'Letzte Endzeit (ISO)',
      'Gesamte Sitzungsdauer (ms)',
      'Gesamte Betriebsdauer (ms)',
    ],
  ],
] as const)('labels the grouped fields in %s', async (language, labels) => {
  useTranslationState.setState({ language });
  state.rows = [{ id: 1, resourceId: 7, user: { id: 4 }, userId: 4, usageInMinutes: 1 }];
  await renderExport();

  setGrouped(true);

  const label = (key: string) => state.fields.find((c) => c.key === key)?.label;
  expect(
    ['sessionCount', 'firstStartTimeISO', 'lastEndTimeISO', 'sessionDurationMs', 'operatingDurationMs'].map(label),
  ).toEqual(labels);
});

it('exports the user id of the row when the row has no user, per session and grouped', async () => {
  state.rows = [{ id: 1, resourceId: 7, user: null, userId: 4, usageInMinutes: 1 }];
  await renderExport();
  const value = (key: string) => state.fields.find((c) => c.key === key)?.getter(state.items[0] as never);
  const expectUserCells = () => {
    expect(value('userId')).toBe(4);
    expect(value('username') ?? '').toBe('');
    expect(value('userDisplayName')).toBe('');
    expect(value('userEmail')).toBe('');
    expect(value('userExternalIdentifier')).toBe('');
  };

  expectUserCells();
  setGrouped(true);
  expectUserCells();
});
