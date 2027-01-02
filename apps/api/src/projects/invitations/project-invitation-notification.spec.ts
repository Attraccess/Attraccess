import type { ProjectInvitationRecord, ProjectRecord, UserContact } from '@attraccess/application-models';
import type { AuditRecorder } from '../../audit/recorder/audit-event';
import type { EmailService } from '../../email/email.service';
import type {
  NotificationDispatchService,
  NotificationDispatchOptions,
} from '../../notifications/notification-dispatch.service';
import type { ProjectAccessService } from '../project-access.service';
import type { ProjectInvitationStore, ProjectStore } from '../project.port';
import { ProjectInvitations } from './project-invitations';

const recipient = (locale: string | null) => ({ id: 9, locale }) as never;

async function dispatched(inviter: { username: string } | null) {
  const dispatch = jest.fn();
  const invitations = new ProjectInvitations(
    {} as AuditRecorder,
    {} as ProjectAccessService,
    {} as ProjectStore,
    {} as ProjectInvitationStore,
    { dispatch } as unknown as NotificationDispatchService,
    {} as EmailService,
  );
  await invitations.dispatchProjectInvitationNotification(
    { id: 9 } as UserContact,
    { id: 3, name: 'Robot arm' } as ProjectRecord,
    { id: 7, inviterId: 2, inviter } as unknown as ProjectInvitationRecord,
  );
  const options = dispatch.mock.calls[0][0] as NotificationDispatchOptions;
  const text = (part: 'title' | 'body', locale: string | null) => {
    const value = options[part];
    return typeof value === 'function' ? value(recipient(locale)) : value;
  };
  return { options, text };
}

describe('project invitation notification', () => {
  it('speaks the language of the invited person', async () => {
    const { text } = await dispatched({ username: 'maria' });
    expect(text('title', 'de')).toBe('Sie wurden zu Robot arm eingeladen');
    expect(text('body', 'de-AT')).toBe('maria hat Sie eingeladen, dem Projekt Robot arm beizutreten.');
    expect(text('title', 'en')).toBe('You have been invited to Robot arm');
    expect(text('body', null)).toBe('maria invited you to join Robot arm.');
  });

  it('translates the unknown inviter too', async () => {
    const { text } = await dispatched(null);
    expect(text('body', 'de')).toBe('Ein Projektbesitzer hat Sie eingeladen, dem Projekt Robot arm beizutreten.');
    expect(text('body', 'en')).toBe('A project owner invited you to join Robot arm.');
  });

  it('links to the parameter the projects page reads', async () => {
    expect((await dispatched(null)).options.url).toBe('/projects?invitationId=7');
  });
});
