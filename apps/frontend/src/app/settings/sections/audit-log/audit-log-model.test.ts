import { describe, expect, it, vi } from 'vitest';
import en from './en.json';
import de from './de.json';
import { ApiError, AuditSortField, EndedDespiteDevice, SortDirection } from '@attraccess/react-query-client';
import type { AuditEntryDto, AuditMetaDto } from '@attraccess/react-query-client';
import {
  auditCsv,
  changes,
  csvCell,
  displayValue,
  emptyFilters,
  exportAuditEntries,
  filterRequest,
  filterVocabulary,
  lateHappenedAt,
  rejectsEventPrefix,
  pluginDomainLabel,
  pluginDomains,
  togglePluginDomain,
} from './audit-log-model';

const entry: AuditEntryDto = {
  id: 10,
  at: '2026-09-13T12:00:00Z',
  domain: 'resource',
  pluginId: 'core',
  action: 'resource.updated',
  operationId: 'op',
  actorId: null,
  authenticationMethod: null,
  apiTokenId: null,
  outcome: 'succeeded',
  subjectType: 'resource',
  subjectId: 2,
  details: {},
};

describe('audit export and filtering', () => {
  it('exports the entire applied filter from the newest page, independently of the viewed cursor', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({ items: [entry], nextCursor: 10 })
      .mockResolvedValueOnce({ items: [{ ...entry, id: 9 }], nextCursor: null });
    const result = await exportAuditEntries({ domain: 'resource', actorId: 7, beforeId: 5 }, load);
    expect(result.map((row) => row.id)).toEqual([10, 9]);
    expect(load.mock.calls.map(([query]) => query)).toEqual([
      { domain: 'resource', actorId: 7, beforeId: undefined, limit: 100 },
      { domain: 'resource', actorId: 7, beforeId: 10, limit: 100 },
    ]);
  });
  it('exports oldest first when sorted ascending, following the growing cursor', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({ items: [{ ...entry, id: 1 }], nextCursor: 1 })
      .mockResolvedValueOnce({ items: [{ ...entry, id: 2 }], nextCursor: 2 })
      .mockResolvedValueOnce({ items: [{ ...entry, id: 3 }], nextCursor: null });
    const request = { domain: 'identity', sortBy: AuditSortField.AT, sortDirection: SortDirection.ASC };
    const result = await exportAuditEntries(request, load);
    expect(result.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(load.mock.calls.map(([query]) => query)).toEqual([
      { ...request, beforeId: undefined, limit: 100 },
      { ...request, beforeId: 1, limit: 100 },
      { ...request, beforeId: 2, limit: 100 },
    ]);
  });
  it('fails an ascending export cursor that does not grow', async () => {
    await expect(
      exportAuditEntries(
        { sortBy: AuditSortField.AT, sortDirection: SortDirection.ASC },
        vi.fn().mockResolvedValue({ items: [entry], nextCursor: 10 }),
      ),
    ).rejects.toThrow('Invalid audit cursor');
  });
  it('fails a repeated export cursor instead of looping forever', async () => {
    await expect(exportAuditEntries({}, vi.fn().mockResolvedValue({ items: [entry], nextCursor: 10 }))).rejects.toThrow(
      'Invalid audit cursor',
    );
  });
  it('preserves full details and protects spreadsheet cells from formula injection', () => {
    expect(csvCell(' =HYPERLINK("https://example.test")')).toBe('"\' =HYPERLINK(""https://example.test"")"');
    expect(csvCell('value, "quoted"')).toBe('"value, ""quoted"""');
    const csv = auditCsv([
      {
        ...entry,
        subjectLabel: '=1+1',
        authenticationMethod: 'api-token',
        apiTokenId: 19,
        pluginId: 'demo-fixture',
        ipAddress: '2001:db8::1',
        userAgent: '=diagnostic',
        details: { before: '{"name":"old"}', after: '{"name":"new"}' },
      },
    ]);
    expect(csv).toContain("'=1+1");
    expect(csv).toContain('old');
    expect(csv).toContain('new');
    expect(csv).toContain('"api-token","19","demo-fixture","2001:db8::1","\'=diagnostic"');
  });
  it('exports how many photos an entry has, and nothing else about them', () => {
    const photo = { camera: 'front', state: 'stored', reason: null } as const;
    const lines = auditCsv([
      { ...entry, photos: [photo, { camera: 'back', state: 'missing', reason: 'in_use' }] },
      entry,
    ]).split('\r\n');
    const index = lines[0].split(',').indexOf('"Photos"');
    expect(lines.slice(1).map((line) => line.split(',')[index])).toEqual(['"1"', '"0"']);
    expect(lines.join()).not.toContain('in_use');
  });
  it('knows an entry that arrived later than it happened', () => {
    const at = '2026-12-27T12:00:00.000Z';
    const late = '2026-12-27T09:00:00.000Z';
    expect(lateHappenedAt({ ...entry, at, details: { happenedAt: late } })).toBe(late);
    expect(lateHappenedAt({ ...entry, at, details: { happenedAt: '2026-12-27T11:59:58.000Z' } })).toBeUndefined();
    expect(lateHappenedAt({ ...entry, at, details: {} })).toBeUndefined();
  });
  it('exports the actor display name as "Actor" and the username in its own column', () => {
    const lines = auditCsv([
      { ...entry, actorId: 7, actorDisplayName: 'Ada Lovelace', actorUsername: 'ada', actorUsernameSource: 'current' },
      { ...entry, actorId: 8, actorUsername: 'bob' },
    ]).split('\r\n');
    const columns = lines[0].split(',');
    const column = (line: string, name: string) => line.split(',')[columns.indexOf(`"${name}"`)];
    expect(columns.slice(5, 9)).toEqual(['"Actor ID"', '"Actor"', '"Actor username"', '"Actor username source"']);
    expect(column(lines[1], 'Actor')).toBe('"Ada Lovelace"');
    expect(column(lines[1], 'Actor username')).toBe('"ada"');
    expect(column(lines[1], 'Actor username source')).toBe('"current"');
    // Without a display name the username stands in for it.
    expect(column(lines[2], 'Actor')).toBe('"bob"');
    expect(column(lines[2], 'Actor username')).toBe('"bob"');
  });
  it('rejects reversed dates and unsafe IDs without throwing', () => {
    expect(filterRequest({ ...emptyFilters, from: '2026-09-13T12:00', to: '2026-09-12T12:00' })).toEqual({
      error: 'invalidRange',
    });
    expect(filterRequest({ ...emptyFilters, actorId: '9007199254740992' })).toEqual({ error: 'invalidId' });
    expect(filterRequest({ ...emptyFilters, from: 'invalid' })).toEqual({ error: 'invalidDate' });
  });
  it('rejects unsupported free-text filters before they can be applied', () => {
    const subjectTypes = ['billing.transaction', 'resource'];
    expect(filterRequest({ ...emptyFilters, eventPrefix: 'resource..updated' })).toEqual({
      error: 'invalidEventPrefix',
    });
    expect(filterRequest({ ...emptyFilters, subjectType: 'transaction' }, { subjectTypes })).toEqual({
      error: 'invalidSubjectType',
    });
    expect(filterRequest({ ...emptyFilters, eventPrefix: 'billing.transaction.' })).toEqual({
      request: { eventPrefix: 'billing.transaction.' },
    });
    expect(filterRequest({ ...emptyFilters, subjectType: 'billing.transaction' }, { subjectTypes })).toEqual({
      request: { subjectType: 'billing.transaction' },
    });
  });
  it('accepts plugin subject types from meta and falls back to the API shape', () => {
    expect(filterRequest({ ...emptyFilters, subjectType: 'demo.device' }, { subjectTypes: ['demo.device'] })).toEqual({
      request: { subjectType: 'demo.device' },
    });
    expect(filterRequest({ ...emptyFilters, subjectType: 'demo.device' })).toEqual({
      request: { subjectType: 'demo.device' },
    });
    expect(filterRequest({ ...emptyFilters, subjectType: 'Demo..Device' })).toEqual({ error: 'invalidSubjectType' });
  });
  it('accepts only event prefixes that start with a known action segment once meta loaded', () => {
    const vocabulary = filterVocabulary({
      domains: [],
      subjectTypes: [],
      actions: ['resource.updated', 'maintenance_schedule.created', 'demo.publication'],
    });
    expect(vocabulary.eventPrefixes).toEqual(['resource', 'maintenance_schedule', 'demo']);
    for (const prefix of ['resource', 'resource.', 'maintenance_schedule', 'demo.publication'])
      expect(filterRequest({ ...emptyFilters, eventPrefix: prefix }, vocabulary)).toEqual({
        request: { eventPrefix: prefix },
      });
    for (const prefix of ['foo', 'nonsense.created', 'resources'])
      expect(filterRequest({ ...emptyFilters, eventPrefix: prefix }, vocabulary)).toEqual({
        error: 'invalidEventPrefix',
      });
    // Before meta loaded, only the API's shape check applies; the server still rejects unknown prefixes.
    expect(filterVocabulary(undefined)).toEqual({});
    expect(filterRequest({ ...emptyFilters, eventPrefix: 'foo' })).toEqual({ request: { eventPrefix: 'foo' } });
  });
  it.each([
    ['a string message naming eventPrefix', 400, 'eventPrefix must start with a recognized audit event prefix', true],
    ['a message list naming eventPrefix', 400, ['limit must be positive', 'eventPrefix must start with…'], true],
    ['a 400 about another field', 400, ['actorId must be a positive integer'], false],
    ['a server error naming eventPrefix', 500, 'eventPrefix lookup failed', false],
    ['a body without a message', 400, undefined, false],
  ])('recognises an API rejection of the event prefix: %s', (_case, status, message, rejected) => {
    const error = new ApiError(
      { method: 'GET', url: '/api/audit' },
      { body: message === undefined ? {} : { message }, ok: false, status, statusText: '', url: '/api/audit' },
      'Request failed',
    );
    expect(rejectsEventPrefix(error)).toBe(rejected);
  });
  it('does not treat a transport error as a rejected event prefix', () => {
    expect(rejectsEventPrefix(new Error('eventPrefix offline'))).toBe(false);
  });
  it('exposes plugin-contributed domains and localized labels from meta only', () => {
    const meta: AuditMetaDto = {
      domains: [
        { id: 'resource', source: 'core' },
        { id: 'demo', source: 'plugin', labels: { en: 'Demo devices', de: 'Demo-Geräte' } },
      ],
      subjectTypes: ['resource', 'demo.device'],
      actions: ['resource.updated', 'demo.publication'],
    };
    expect(pluginDomains(meta)).toEqual([
      { id: 'demo', source: 'plugin', labels: { en: 'Demo devices', de: 'Demo-Geräte' } },
    ]);
    expect(pluginDomains(undefined)).toEqual([]);
    expect(pluginDomainLabel(pluginDomains(meta)[0].labels, 'de')).toBe('Demo-Geräte');
    expect(pluginDomainLabel(pluginDomains(meta)[0].labels, 'en')).toBe('Demo devices');
    expect(pluginDomainLabel(undefined, 'en')).toBeUndefined();
  });
  it('toggles plugin domains through the disabled blocklist', () => {
    expect(togglePluginDomain([], 'demo', false)).toEqual(['demo']);
    expect(togglePluginDomain(['demo'], 'demo', false)).toEqual(['demo']);
    expect(togglePluginDomain(['demo', 'other'], 'demo', true)).toEqual(['other']);
  });
  it('renders old malformed snapshots without dropping their recorded value', () => {
    expect(changes({ ...entry, details: { before: '{"truncated":', after: '{"valid":true}' } })).toEqual([
      { field: 'value', before: '{"truncated":', after: undefined },
      { field: 'valid', before: undefined, after: true },
    ]);
  });
  it('compares the scalar before and after summaries emitted by plugins', () => {
    expect(
      changes({
        ...entry,
        details: {
          'before.channelCount': 2,
          'after.channelCount': 3,
          'before.pointCount': 4,
          'after.pointCount': 4,
        },
      }),
    ).toEqual([{ field: 'channelCount', before: 2, after: 3 }]);
  });
  it('shows only changed nested SSO fields and formats recorded structured metadata', () => {
    const before = { name: 'Company IdP', configuration: { issuer: 'https://old.example.test', scopes: ['email'] } };
    const after = { ...before, configuration: { ...before.configuration, issuer: 'https://new.example.test' } };
    expect(changes({ ...entry, details: { before: JSON.stringify(before), after: JSON.stringify(after) } })).toEqual([
      { field: 'configuration.issuer', before: 'https://old.example.test', after: 'https://new.example.test' },
    ]);
    expect(displayValue('{"added":["reader"],"removed":[]}')).toBe(
      JSON.stringify({ added: ['reader'], removed: [] }, null, 2),
    );
    expect(displayValue('{"truncated":')).toBe('{"truncated":');
  });
  it('shows an empty value, such as an empty list, as a dash', () => {
    const [change] = changes({ ...entry, details: { before: '', after: 'wago' } });
    expect([displayValue(change.before), displayValue(change.after)]).toEqual(['—', 'wago']);
  });
  it('still shows a rule that no longer exists in an older password policy entry', () => {
    const details = { before: '{"minLength":12,"rotationDays":0}', after: '{"minLength":12,"rotationDays":90}' };
    expect(changes({ ...entry, details })).toEqual([{ field: 'rotationDays', before: 0, after: 90 }]);
  });
  it('shows explicitly recorded changed fields when snapshots are absent or partial', () => {
    expect(changes({ ...entry, details: { changedFields: '["name","enabled"]', 'after.enabled': 0 } })).toEqual([
      { field: 'enabled', before: undefined, after: 0 },
      { field: 'name', before: undefined, after: undefined },
    ]);
  });
});

describe('project switch audit entry', () => {
  it.each([
    ['en', en, '(split)', '(whole session)'],
    ['de', de, '(Aufteilung)', '(ganze Sitzung)'],
  ])('names the action and its details in %s', (_language, translations, split, whole) => {
    // Both are project changes; only the mode in brackets tells them apart in the log.
    expect(translations.events['usage_session.project_switched']).toContain(split);
    expect(translations.events['usage_session.project_reassigned']).toContain(whole);
    expect(translations.fields).toHaveProperty('newUsageId');
    expect(translations.fields).toHaveProperty('previousProjectId');
  });
});

describe('session end despite a failed device', () => {
  it.each([
    ['en', en],
    ['de', de],
  ])('has a label for the field and each of its values in %s', (_language, { fields, fieldValues }) => {
    expect(fields.endedDespite).toBeTruthy();
    const labels: Record<string, string> = fieldValues.endedDespite;
    expect(Object.keys(labels).sort()).toEqual(Object.values(EndedDespiteDevice).sort());
    expect(new Set(Object.values(labels).filter(Boolean)).size).toBe(Object.values(EndedDespiteDevice).length);
  });
});

it('shows a provider setting that is no longer left out without an empty list of omissions', () => {
  const recorded = (configuration: unknown) => JSON.stringify({ id: 5, configuration });
  const details = {
    before: recorded({ issuer: '', omitted: { issuer: { byteLength: 0 } } }),
    after: recorded({ issuer: 'https://idp.example/', omitted: {} }),
  };
  expect(changes({ ...entry, details } as AuditEntryDto).map(({ field }) => field)).toEqual([
    'configuration.issuer',
    'configuration.omitted.issuer.byteLength',
  ]);
});
