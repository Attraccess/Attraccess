import { expect, it } from 'vitest';
import type { AuditEntryDto } from '@attraccess/react-query-client';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { target } from './target';

const t = ((key: string) => key) as unknown as TFunction;
const entry = (subjectType: string) => ({ subjectType, subjectId: 1207168769948572, details: {} }) as AuditEntryDto;

it('shows the record number of a target', () => {
  expect(target(entry('flow'), t)).toContain('#1207168769948572');
});

it.each(['device', 'custom-device', 'plugin-system'])(
  'leaves out the number of a %s, which says nothing to anybody',
  (type) => {
    expect(target(entry(type), t)).not.toContain('#');
  },
);
