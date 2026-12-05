import type { ResourceRecord, UsageSession } from '@attraccess/application-models';
import { toResourceDto } from './resource.dto';
import { expectOnlyUserSummaries, sessionWithPrivateUsers } from '../usage/dtos/usage-session-response.test-fixture';

describe('toResourceDto', () => {
  const viewer = (id: number, ...permissions: string[]) => ({
    id,
    effectivePermissions: new Set(permissions) as never,
  });

  it('reduces the user of an embedded usage to the summary, never its mail address or tokens', () => {
    const usage = {
      id: 7,
      resourceId: 1,
      userId: 3,
      startTime: new Date('2026-01-01T10:00:00Z'),
      endTime: null,
      user: {
        id: 3,
        username: 'ada',
        email: 'ada@example.com',
        passwordResetToken: 'reset-hash',
        nfcKeySeedToken: 'seed',
      },
    } as unknown as UsageSession;
    const record = { id: 1, name: 'Laser', usages: [usage] } as unknown as ResourceRecord;

    const json = JSON.stringify(toResourceDto(record, viewer(9)));

    expect(json).toContain('"username":"ada"');
    expect(json).not.toContain('ada@example.com');
    expect(json).not.toContain('reset-hash');
    expect(json).not.toContain('seed');
  });

  // ATT-1449: resource reads (list, in-use, by id) embed the running sessions for everyone who may see them.
  it("embeds usages with user summaries, and another user's billing factor only for who may see it", () => {
    const record = { id: 1, name: 'Laser', usages: [sessionWithPrivateUsers()] } as unknown as ResourceRecord;

    const [ordinary] = toResourceDto(record, viewer(9)).usages ?? [];
    expect(expectOnlyUserSummaries(ordinary)).toEqual([
      '$.user',
      '$.supervisorUser',
      '$.project.owner',
      '$.formSubmissions[0].user',
    ]);
    expect(ordinary).not.toHaveProperty('billingFactor');
    expect(ordinary).not.toHaveProperty('billingTransaction');
    expect(toResourceDto(record, viewer(2)).usages?.[0].billingFactor).toBe(80);
    expect(toResourceDto(record, viewer(9, 'billing.read')).usages?.[0].billingFactor).toBe(80);
  });

  it('leaves usages out when the read did not load them', () => {
    expect(toResourceDto({ id: 1, name: 'Laser' } as ResourceRecord, viewer(9))).not.toHaveProperty('usages');
  });
});
