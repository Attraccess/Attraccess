import { describe, expect, it } from 'vitest';
import type { AccessResourceDto } from '@attraccess/react-query-client';
import {
  buildGroupRows,
  countIntroduced,
  explainResource,
  matchesStatus,
  renewTarget,
  revokedSince,
  searchResources,
  UNGROUPED_ID,
} from './accessModel';

const resource = (id: number, name: string, over: Partial<AccessResourceDto> = {}): AccessResourceDto => ({
  id,
  name,
  groupIds: [],
  introduction: null,
  groupIntroductions: [],
  isIntroducer: false,
  isMaintainer: false,
  isRetrainingDue: false,
  isBlocked: false,
  ...over,
});
const given = (changedAt = '2030-01-01T00:00:00Z', isRetrainingDue = false) => ({
  isGranted: true,
  changedAt,
  isRetrainingDue,
});
const revoked = (changedAt: string) => ({ isGranted: false, changedAt, isRetrainingDue: false });
const group = (id: number, name: string, introduction: ReturnType<typeof given> | null = null) => ({
  id,
  name,
  introduction,
});

describe('buildGroupRows', () => {
  const access = {
    groups: [
      group(1, 'Wood', given()),
      group(2, 'Metal'),
      group(3, 'Laser', given('2029-01-01T00:00:00Z', true)),
      group(4, 'Ceramics'),
      group(5, 'Textile'),
    ],
    resources: [
      resource(1, 'Saw', { groupIds: [1] }),
      resource(2, 'Lathe', { groupIds: [2], introduction: given() }),
      resource(3, 'Welder', { groupIds: [2] }),
      resource(4, 'Cutter', { groupIds: [3] }),
      resource(5, 'Loom', { groupIds: [5], introduction: given() }),
      resource(6, 'Vacuum'),
    ],
  };
  const rows = buildGroupRows(access);

  it('puts retraining first, then by name, and the resources without a group last', () => {
    expect(rows.map((row) => row.name)).toEqual(['Laser', 'Ceramics', 'Metal', 'Textile', 'Wood', '']);
    expect(rows[rows.length - 1].id).toBe(UNGROUPED_ID);
  });

  it('gives every group its status and action', () => {
    const of = (name: string) => rows.find((row) => row.name === name);
    expect(of('Laser')).toMatchObject({ status: 'retraining', action: 'renew' });
    expect(of('Wood')).toMatchObject({ status: 'whole', action: 'menu', introducedCount: 0 });
    expect(of('Metal')).toMatchObject({ status: 'some', action: 'grant', introducedCount: 1 });
    expect(of('Textile')).toMatchObject({ status: 'all', action: 'grant' });
    expect(of('Ceramics')).toMatchObject({ status: 'none', action: 'grant', resources: [] });
    expect(of('')).toMatchObject({ status: 'none', action: 'show' });
  });

  it('only offers to show a group whose single resources are due, also the one without a group', () => {
    const due = buildGroupRows({
      groups: [group(2, 'Metal')],
      resources: [
        resource(2, 'Lathe', { groupIds: [2], introduction: given(undefined, true), isRetrainingDue: true }),
        resource(6, 'Vacuum', { introduction: given(undefined, true), isRetrainingDue: true }),
      ],
    });
    expect(due.map((row) => [row.id, row.status, row.action])).toEqual([
      [2, 'retraining', 'show'],
      [UNGROUPED_ID, 'retraining', 'show'],
    ]);
  });

  it('counts "All resources" under the filter "Some resources"', () => {
    expect(rows.filter((row) => matchesStatus(row, 'some')).map((row) => row.name)).toEqual(['Metal', 'Textile']);
    expect(rows.filter((row) => matchesStatus(row, 'whole')).map((row) => row.name)).toEqual(['Wood']);
    expect(rows.filter((row) => matchesStatus(row, 'all'))).toHaveLength(6);
  });

  it('counts each resource once, by introductions only', () => {
    expect(
      countIntroduced([
        resource(1, 'A', { groupIds: [1, 2], introduction: given(), groupIntroductions: [{ groupId: 1, ...given() }] }),
        resource(2, 'B', { isIntroducer: true }),
        resource(3, 'C', { introduction: revoked('2030-01-01T00:00:00Z') }),
      ]),
    ).toBe(1);
  });
});

describe('searchResources', () => {
  const access = {
    groups: [group(1, 'Wood workshop')],
    resources: [resource(1, 'Saw', { groupIds: [1] }), resource(2, 'Lathe')],
  };

  it('finds by the name of the resource or of its group, in any case', () => {
    expect(searchResources(access, 'WOOD', 'Not in a group').map((r) => r.name)).toEqual(['Saw']);
    expect(searchResources(access, 'lat', 'Not in a group').map((r) => r.name)).toEqual(['Lathe']);
    expect(searchResources(access, 'not in', 'Not in a group').map((r) => r.name)).toEqual(['Lathe']);
    expect(searchResources(access, 'press', 'Not in a group')).toEqual([]);
  });
});

describe('explainResource', () => {
  const groups = [group(1, 'Wood')];

  it('names the way the user may use it', () => {
    const reason = (over: Partial<AccessResourceDto>) => explainResource(resource(1, 'Saw', over), groups).reason;
    expect(reason({ isIntroducer: true })).toEqual({ kind: 'introducer' });
    expect(reason({ isMaintainer: true })).toEqual({ kind: 'maintainer' });
    expect(reason({ introduction: given() })).toMatchObject({ kind: 'direct' });
    expect(reason({ groupIntroductions: [{ groupId: 1, ...given() }] })).toMatchObject({
      kind: 'group',
      group: { name: 'Wood' },
    });
    expect(reason({ groupIntroductions: [{ groupId: null, ...given() }] })).toMatchObject({
      kind: 'group',
      group: null,
    });
    expect(reason({})).toEqual({ kind: 'none' });
    expect(reason({ introduction: revoked('2030-03-01T00:00:00Z') })).toEqual({
      kind: 'revoked',
      since: '2030-03-01T00:00:00Z',
    });
  });

  it('prefers a valid group introduction over a due direct one', () => {
    const both = resource(1, 'Saw', {
      introduction: given(undefined, true),
      groupIntroductions: [{ groupId: 1, ...given() }],
    });
    expect(explainResource(both, groups).reason).toMatchObject({ kind: 'group', isDue: false });
  });

  it('names the due introduction while retraining is due, although another one is not', () => {
    const direct = resource(1, 'Saw', {
      isRetrainingDue: true,
      introduction: given('2029-01-01T00:00:00Z', true),
      groupIntroductions: [{ groupId: 1, ...given() }],
    });
    expect(explainResource(direct, groups).reason).toMatchObject({ kind: 'direct', isDue: true });

    const throughGroup = resource(1, 'Saw', {
      isRetrainingDue: true,
      introduction: given(),
      groupIntroductions: [{ groupId: 1, ...given('2029-01-01T00:00:00Z', true) }],
    });
    expect(explainResource(throughGroup, groups).reason).toMatchObject({ kind: 'group', isDue: true });
  });
});

describe('revokedSince', () => {
  it('is the latest revocation, of the resource or of a group of it, unless still introduced', () => {
    const revocations = {
      introduction: revoked('2030-01-01T00:00:00Z'),
      groupIntroductions: [{ groupId: 1, ...revoked('2030-03-01T00:00:00Z') }],
    };
    expect(revokedSince(resource(1, 'Saw', revocations))).toBe('2030-03-01T00:00:00Z');
    expect(
      revokedSince(resource(1, 'Saw', { groupIntroductions: [{ groupId: 1, ...revoked('2030-03-01T00:00:00Z') }] })),
    ).toBe('2030-03-01T00:00:00Z');
    expect(
      revokedSince(resource(1, 'Saw', { introduction: given(), groupIntroductions: revocations.groupIntroductions })),
    ).toBeNull();
    expect(revokedSince(resource(1, 'Saw'))).toBeNull();
  });
});

describe('renewTarget', () => {
  const groups = [group(1, 'Wood')];

  it('renews what is due: the resource itself, else the group', () => {
    expect(renewTarget(resource(3, 'Saw', { introduction: given(undefined, true) }), groups)).toMatchObject({
      type: 'resource',
      id: 3,
    });
    expect(
      renewTarget(resource(3, 'Saw', { groupIntroductions: [{ groupId: 1, ...given(undefined, true) }] }), groups),
    ).toEqual({ type: 'group', id: 1, name: 'Wood' });
  });

  it('renews nothing when only a group the viewer may not see is due', () => {
    const hidden = resource(3, 'Saw', { groupIntroductions: [{ groupId: null, ...given(undefined, true) }] });
    expect(renewTarget(hidden, groups)).toBeNull();
    // A direct introduction that is not due would not help either.
    expect(renewTarget({ ...hidden, introduction: given() }, groups)).toBeNull();
  });
});
