import type { AuditEntry } from '@attraccess/application-models';
import type { AuditEntryReader } from '../audit-persistence.port';
import { auditEntriesWithLabels } from './labels';

const roleEntry = (id: number, subjectId: number, details: AuditEntry['details']): AuditEntry => ({
  id,
  at: new Date(0),
  domain: 'identity',
  pluginId: 'core',
  action: 'identity.role_updated',
  operationId: 'operation',
  actorId: null,
  authenticationMethod: 'session',
  apiTokenId: null,
  ipAddress: null,
  userAgent: null,
  outcome: 'succeeded',
  subjectType: 'identity.role',
  subjectId,
  details,
});

describe('labels of role entries', () => {
  const findCurrentNames = jest.fn();
  const reader = { findCurrentNames } as unknown as AuditEntryReader;
  beforeEach(() => findCurrentNames.mockReset());

  it('asks once for the names of all roles, and leaves a role with neither name nor key unlabelled', async () => {
    findCurrentNames.mockResolvedValue(new Map([[1, 'Workshop lead']]));
    const [named, sameRole, deleted, unknown] = await auditEntriesWithLabels(reader, [
      roleEntry(1, 1, { role: 'workshop-lead' }),
      roleEntry(2, 1, { role: 'workshop-lead' }),
      roleEntry(3, 2, { role: 'temp-helper' }),
      roleEntry(4, 3, {}),
    ]);
    expect(findCurrentNames.mock.calls).toEqual([['role', [1, 2, 3]]]);
    expect(named).toMatchObject({ subjectLabel: 'Workshop lead', subjectLabelSource: 'current' });
    expect(sameRole).toMatchObject({ subjectLabel: 'Workshop lead', subjectLabelSource: 'current' });
    expect(deleted).toMatchObject({ subjectLabel: 'temp-helper', subjectLabelSource: 'recorded' });
    expect(unknown.subjectLabel).toBeUndefined();
  });

  it('still lists the entries, with the recorded key, when the names cannot be looked up', async () => {
    findCurrentNames.mockRejectedValue(new Error('unavailable'));
    const [entry] = await auditEntriesWithLabels(reader, [roleEntry(1, 1, { role: 'workshop-lead' })]);
    expect(entry).toMatchObject({ subjectLabel: 'workshop-lead', subjectLabelSource: 'recorded' });
  });
});
