import {
  FormFieldType,
  type ProjectRecord,
  ResourceFormAction,
  type UsageFormSubmissionDraft,
  type UsageSession,
} from '@attraccess/application-models';
import { flowProject, flowUser, usageFlowPayload } from './usage-flow-payload';
import { privateUserRecord } from '../../../users-and-auth/users/user-summary.test-fixture';
import { sessionWithPrivateUsers } from '../dtos/usage-session-response.test-fixture';

/** The only keys a user in a flow payload may have (ATT-1449). */
const FLOW_USER_KEYS = ['displayName', 'firstName', 'id', 'lastName', 'username'];

/** Every object in the payload that carries a `username`, with its path and keys. */
function flowUsers(json: unknown, path = '$'): { path: string; keys: string[] }[] {
  if (Array.isArray(json)) return json.flatMap((item, index) => flowUsers(item, `${path}[${index}]`));
  if (!json || typeof json !== 'object') return [];
  const own = 'username' in json ? [{ path, keys: Object.keys(json).sort() }] : [];
  return [...own, ...Object.entries(json).flatMap(([key, value]) => flowUsers(value, `${path}.${key}`))];
}

function expectOnlyFlowUsers(payload: unknown): string[] {
  const json = JSON.parse(JSON.stringify(payload));
  const users = flowUsers(json);
  for (const user of users) expect(user).toEqual({ path: user.path, keys: FLOW_USER_KEYS });
  expect(JSON.stringify(json)).not.toContain('@example.test');
  return users.map((user) => user.path);
}

const session = (user: Record<string, unknown>): UsageSession =>
  ({ id: 1, userId: 5, resource: { id: 2, name: 'Laser' }, user }) as unknown as UsageSession;

describe('usageFlowPayload', () => {
  it('gives flows first name, last name and display name next to the username', () => {
    const { user } = usageFlowPayload(session({ id: 5, username: 'ada', firstName: 'Ada', lastName: 'Lovelace' }));
    expect(user).toMatchObject({
      username: 'ada',
      firstName: 'Ada',
      lastName: 'Lovelace',
      displayName: 'Ada Lovelace',
    });
  });

  it('falls back to the username without names', () => {
    const { user } = usageFlowPayload(session({ id: 5, username: 'ada' }));
    expect(user).toMatchObject({ firstName: null, lastName: null, displayName: 'ada' });
  });

  it('gives an image answer as the list of image ids and leaves a text answer as written', () => {
    const answer = (id: number, type: FormFieldType, value: string) => ({
      value,
      fieldDefinition: { id, formId: 3, name: `F${id}`, type, isRequired: false, description: null, position: id },
    });
    const submission = {
      formId: 3,
      form: { id: 3, name: 'Check-in' },
      resourceUsageId: 1,
      userId: 5,
      action: ResourceFormAction.START,
      data: {
        1: answer(1, FormFieldType.IMAGE, '["a","b"]'),
        2: answer(2, FormFieldType.TEXT, '["a","b"]'),
      },
    } as unknown as UsageFormSubmissionDraft;

    const { formSubmissions } = usageFlowPayload(session({ id: 5, username: 'ada' }), [submission]);

    expect(formSubmissions).toEqual({
      3: {
        formName: 'Check-in',
        answers: { 1: { value: ['a', 'b'], name: 'F1' }, 2: { value: '["a","b"]', name: 'F2' } },
      },
    });
  });
});

/** ATT-1449: flows forward their input to webhooks, MQTT and plugins, so it names users and carries no billing data. */
describe('flow payload privacy', () => {
  it('reduces the user, the supervisor and the project owner to flow users', () => {
    const payload = usageFlowPayload(sessionWithPrivateUsers());

    expect(expectOnlyFlowUsers(payload)).toEqual(['$.user', '$.supervisorUser', '$.project.owner']);
    expect(payload.user).toEqual({
      id: 2,
      username: 'user-2',
      firstName: 'First 2',
      lastName: 'Last 2',
      displayName: 'First 2 Last 2',
    });
  });

  it('sends only the known session fields, so a new relation on the session does not reach flows unmapped', () => {
    const json = JSON.parse(JSON.stringify(usageFlowPayload(sessionWithPrivateUsers())));

    expect(Object.keys(json).sort()).toEqual(
      [
        'attributedOperatingDurationInMinutes',
        'autoEndAt',
        'autoEndWarnedOffsetMinutes',
        'creditsPerUsage',
        'endNotes',
        'endTime',
        'estimatedDurationMinutes',
        'formSubmissions',
        'id',
        'isFinalized',
        'lifecyclePending',
        'maxAutoEndAt',
        'meterRates',
        'operatingDurationCreditsPerMinute',
        'previousUsageId',
        'project',
        'projectId',
        'projectSwitchCharging',
        'resource',
        'resourceId',
        'sessionDurationCreditsPerMinute',
        'sessionStartTime',
        'startNotes',
        'startTime',
        'supervisorUser',
        'supervisorUserId',
        'usageAction',
        'usageInMinutes',
        'user',
        'userId',
      ].sort(),
    );
  });

  it('carries neither the bill nor the session billing factor', () => {
    const payload = usageFlowPayload(sessionWithPrivateUsers());

    expect(payload).not.toHaveProperty('billingTransaction');
    expect(payload).not.toHaveProperty('billingFactor');
    expect(payload).toMatchObject({ id: 10, userId: 2, sessionDurationCreditsPerMinute: 5 });
  });

  it('drops the sessions and introductions of the resource, which would carry other users', () => {
    const resource = {
      id: 1,
      name: 'Laser',
      usages: [sessionWithPrivateUsers({ id: 11 })],
      introductions: [{ receiverUser: privateUserRecord(7) }],
    } as unknown as UsageSession['resource'];

    const payload = usageFlowPayload(sessionWithPrivateUsers({ resource }));

    expect(payload.resource).not.toHaveProperty('usages');
    expect(payload.resource).not.toHaveProperty('introductions');
    expect(payload.resource).toMatchObject({ id: 1, name: 'Laser', metadata: null });
  });

  it('keeps an absent supervisor absent and a deleted one null', () => {
    expect(usageFlowPayload(sessionWithPrivateUsers({ supervisorUser: undefined })).supervisorUser).toBeUndefined();
    expect(usageFlowPayload(sessionWithPrivateUsers({ supervisorUser: null })).supervisorUser).toBeNull();
  });

  it('makes a takeover user of a full account principal without its secrets', () => {
    const takeover = { newUser: flowUser(privateUserRecord(6)), oldUser: flowUser(privateUserRecord(2)) };

    expect(expectOnlyFlowUsers(takeover)).toEqual(['$.newUser', '$.oldUser']);
    expect(JSON.stringify(takeover)).not.toMatch(/verify-|reset-|delete-|seed-|ext-/);
    expect(flowUser({ id: 6, username: 'plain' }).displayName).toBe('plain');
  });

  it('reduces the owner of a project in a project change to a flow user', () => {
    const project = sessionWithPrivateUsers().project as ProjectRecord;

    expect(expectOnlyFlowUsers({ previousProject: flowProject(project) })).toEqual(['$.previousProject.owner']);
    expect(flowProject(null)).toBeNull();
    expect(flowProject({ ...project, owner: undefined })).not.toHaveProperty('owner');
  });
});
