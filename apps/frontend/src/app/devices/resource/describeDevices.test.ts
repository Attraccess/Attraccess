import type { ResourceDeviceDto, ResourceDeviceNodeDto } from '@attraccess/react-query-client';
import { describe, expect, it } from 'vitest';
import { describeDevices, distinctFlows, nodePath } from './describeDevices';

const node = (patch: object = {}): ResourceDeviceNodeDto =>
  ({
    flowId: 7,
    flowName: 'Switch',
    flowEnabled: true,
    nodeId: 'n 1',
    type: 'output.device',
    label: null,
    parts: [],
    state: null,
    event: null,
    action: null,
    missing: null,
    ...patch,
  }) as ResourceDeviceNodeDto;

const device = (patch: object = {}): ResourceDeviceDto =>
  ({
    provider: 'shelly',
    providerName: 'Shelly',
    id: 'a/b',
    name: 'Plug',
    health: { state: 'reachable', reason: null, since: null },
    attention: [],
    removable: false,
    renamable: false,
    missing: null,
    values: [],
    nodes: [node()],
    ...patch,
  }) as ResourceDeviceDto;

const t = (key: string, data?: object) => `${key}${data ? ` ${JSON.stringify(data)}` : ''}`;
const describeWith = (devices: ResourceDeviceDto[]) =>
  describeDevices(devices, {
    resourceId: 5,
    t: t as never,
    tShared: ((key: string) => key) as never,
    language: 'en',
  });
const down = { health: { state: 'unreachable', reason: 'timeout', since: null } };

describe('the Devices tile', () => {
  it('names a few devices and says that all is well', () => {
    const state = describeWith([device(), device({ name: 'Lamp', health: { state: 'sleeping' } })]);
    expect(state.summary).toEqual({ value: 'allReachable', hint: 'Plug, Lamp' });
    expect(state.attention).toEqual([]);
  });

  it('counts many devices and does not claim what nobody knows', () => {
    const state = describeWith([1, 2, 3, 4].map((id) => device({ id, health: { state: 'unknown' } })));
    expect(state.summary).toEqual({ value: 'someUnknown', hint: 'count {"count":4}' });
  });

  it('does not call an iPad reachable while its app is closed, but does not report a problem either', () => {
    const closed = { state: 'sleeping', reason: 'ipad_app_closed', since: null };
    const state = describeWith([device(), device({ id: 'b', name: 'iPad', health: closed })]);
    expect(state.summary).toEqual({ value: 'appClosed {"count":1,"total":2}', hint: 'Plug, iPad' });
    expect(state.attention).toEqual([]);
  });

  it('reports a device that cannot be reached, less loudly when only switched-off flows use it', () => {
    const state = describeWith([device(down), device({ id: 'c', ...down, nodes: [node({ flowEnabled: false })] })]);
    expect(state.summary).toMatchObject({ value: 'notReachable {"count":2,"total":2}', count: 1, tone: 'danger' });
    expect(state.attention).toMatchObject([
      {
        severity: 'danger',
        detail: 'There was no answer in time',
        action: { href: '/devices/shelly/a%2Fb' },
      },
      { severity: 'accent' },
    ]);
  });

  it('reports what is missing once, with the way to the node that uses it', () => {
    const nodes = [node(), node({ flowId: 8, flowName: 'Read', nodeId: 'n2', missing: 'state_missing' })];
    const state = describeWith([device({ ...down, missing: 'state_missing', nodes })]);
    expect(state.summary).toMatchObject({ value: 'problems {"count":1}', tone: 'warning' });
    expect(state.attention).toEqual([
      {
        id: 'missing-shelly-a/b',
        severity: 'warning',
        title: 'missingTitle {"name":"Plug","reason":"missing.state_missing"}',
        detail: 'missingDetail {"flows":"Read"}',
        action: { label: 'openFlow', href: nodePath(5, nodes[1]) },
      },
    ]);
  });

  it('passes on what the device reports, with its link or the page of the device', () => {
    const text = { en: 'Battery low', de: 'Batterie schwach' };
    const state = describeWith([
      device({
        attention: [
          { key: 'a', severity: 'warning', text, link: '/shelly' },
          { key: 'b', severity: 'info', text, link: null },
        ],
      }),
    ]);
    expect(state.attention).toMatchObject([
      { severity: 'warning', action: { label: 'look', href: '/shelly' } },
      { severity: 'accent', action: { label: 'openDevice', href: '/devices/shelly/a%2Fb' } },
    ]);
    // The hint is no problem.
    expect(state.summary).toMatchObject({ value: 'problems {"count":1}', count: 1 });
  });

  it('tells a fault once, and does not call it unreachable', () => {
    const health = { state: 'faulted', reason: 'password_missing', since: null };
    const text = { en: 'Store its password', de: 'Passwort hinterlegen' };
    const state = describeWith([device({ health, attention: [{ key: 'a', severity: 'warning', text, link: null }] })]);
    expect(state.attention.map(({ title }) => title)).toEqual([
      'attentionTitle {"name":"Plug","text":"Store its password"}',
    ]);
    expect(state.summary.value).toBe('problems {"count":1}');
    expect(describeWith([device({ health })]).attention).toMatchObject([{ title: 'faultedTitle {"name":"Plug"}' }]);
  });

  it('does not show the ID of a device whose name is lost', () => {
    const state = describeWith([device({ name: 'a/b', missing: 'device_missing' })]);
    expect(state.attention[0].title).toBe('missingTitle {"name":"deletedDevice","reason":"missing.device_missing"}');
    expect(state.summary.hint).toBe('deletedDevice');
  });

  it('lists a flow once, at its first node', () => {
    expect(distinctFlows([node(), node({ nodeId: 'n2' }), node({ flowId: 8 })]).map(({ nodeId }) => nodeId)).toEqual([
      'n 1',
      'n 1',
    ]);
    expect(nodePath(5, node())).toBe('/resources/5/flows/7?node=n%201');
  });
});
