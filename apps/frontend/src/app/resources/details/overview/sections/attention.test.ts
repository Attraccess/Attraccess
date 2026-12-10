import type { ResourceMaintenance, ResourceMaintenanceSchedule } from '@attraccess/react-query-client';
import { describe, expect, it } from 'vitest';
import { maintenanceAttention, UPCOMING_WINDOW_MS } from './maintenanceAttention';
import { meterAttention } from './meterAttention';
import { meteringStatusAttention } from './meteringStatusAttention';

const t = (key: string) => key;
const now = new Date('2026-05-01T12:00:00Z');
const at = (offset: number) => new Date(+now + offset).toISOString();
const schedule = (id: number, ratio: number) =>
  ({ id, name: `schedule ${id}`, progress: { ratio } }) as ResourceMaintenanceSchedule;

describe('maintenance attention', () => {
  it('lists due schedules, open requests and maintenance within the window, in that order', () => {
    const items = maintenanceAttention(
      {
        requests: [{ id: 1, reason: 'Lens is dirty' }],
        upcoming: [
          { id: 2, startTime: at(UPCOMING_WINDOW_MS) },
          { id: 3, startTime: at(UPCOMING_WINDOW_MS + 1000) },
        ] as unknown as ResourceMaintenance[],
        schedules: [schedule(4, 0.99), schedule(5, 1), schedule(6, 1.4)],
        now,
      },
      { t, formatDate: (date) => date, href: '/maintenance' },
    );

    expect(items.map((item) => [item.id, item.severity])).toEqual([
      ['schedule-5', 'danger'],
      ['schedule-6', 'danger'],
      ['request-1', 'warning'],
      ['upcoming-2', 'accent'],
    ]);
    expect(items.every((item) => item.action?.href === '/maintenance')).toBe(true);
  });
});

describe('meter attention', () => {
  const wording = { t, flowsHref: '/flows' };

  it('reports every reason that blocks a start as blocking danger with a fix', () => {
    const items = meterAttention(
      { meters: [{}], reasons: [{ code: 'METER_NOT_CONFIGURED', meterId: 7, meterName: 'kWh' }] },
      wording,
    );

    expect(items).toEqual([
      expect.objectContaining({
        severity: 'danger',
        blocking: true,
        title: 'meters.unconfiguredTitle',
        detail: 'meters.unconfiguredDetail',
        action: { label: 'meters.fix', href: '/flows' },
      }),
    ]);
  });

  it('names a start branch that is only in a switched-off flow', () => {
    const [item] = meterAttention(
      {
        meters: [{}],
        reasons: [{ code: 'METER_NOT_CONFIGURED', meterId: 7, meterName: 'kWh', problems: ['start-switched-off'] }],
      },
      wording,
    );

    expect(item.detail).toBe('meters.switchedOffDetail');
  });

  it('offers to open the meters, and stays quiet while meters load', () => {
    expect(meterAttention({ meters: [], reasons: [] }, wording)).toEqual([
      expect.objectContaining({ id: 'none', action: { label: 'meters.open', section: 'meters' } }),
    ]);
    expect(meterAttention({ reasons: [] }, wording)).toEqual([]);
  });
});

describe('metering status attention', () => {
  const status = [
    { meterId: 1, name: 'a', problems: ['in-disabled-flow'] },
    { meterId: 2, name: 'b', problems: ['shared-needs-collect'], allocation: 'shared' },
    { meterId: 3, name: 'c', problems: ['shared-needs-collect'], allocation: 'session' },
  ];

  it('warns about disabled flows and sharing that cannot be measured, none of it blocking', () => {
    const items = meteringStatusAttention({ reasons: [], status }, { t, flowsHref: '/flows' });

    expect(items.map((item) => item.id)).toEqual(['disabled-1', 'sharing-2']);
    expect(items.every((item) => !item.blocking && item.action?.href === '/flows')).toBe(true);
  });

  it('adds no switched-off warning for a meter whose start is already refused', () => {
    const reasons = [{ code: 'METER_NOT_CONFIGURED', meterId: 1, meterName: 'a', problems: ['start-switched-off'] }];

    expect(meteringStatusAttention({ reasons, status }, { t, flowsHref: '/flows' }).map((item) => item.id)).toEqual([
      'sharing-2',
    ]);
    // One item for one cause, across both sections.
    const all = [
      ...meterAttention({ meters: [{}], reasons }, { t, flowsHref: '/flows' }),
      ...meteringStatusAttention({ reasons, status: [status[0]] }, { t, flowsHref: '/flows' }),
    ];
    expect(all).toHaveLength(1);
  });

  it('sends a billing manager who may not edit flows to the Prices drawer', () => {
    const items = meteringStatusAttention(
      { reasons: [], status, unsettled: [{ sessionId: 9, meterName: 'a', status: 'failed' }] },
      { t },
    );

    expect(items.map((item) => [item.id, item.severity])).toEqual([
      ['unsettled-9', 'danger'],
      ['disabled-1', 'warning'],
      ['sharing-2', 'warning'],
    ]);
    expect(items.every((item) => item.action?.section === 'prices' && !item.blocking)).toBe(true);
  });
});

describe('attention tone', () => {
  it('colours a count by the most urgent item and leaves notes that only suggest something neutral', async () => {
    const { attentionTone, withAttention } = await import('../model/attention');
    const item = (severity: 'danger' | 'warning' | 'accent') => ({ id: severity, severity, title: severity });

    expect(attentionTone([item('accent'), item('warning'), item('danger')])).toBe('danger');
    expect(attentionTone([item('accent'), item('warning')])).toBe('warning');
    expect(attentionTone([item('accent')])).toBeUndefined();
    expect(withAttention({ summary: { value: 'x' } }, [item('accent')]).summary).toEqual({
      value: 'x',
      count: 1,
      tone: undefined,
    });
  });
});
