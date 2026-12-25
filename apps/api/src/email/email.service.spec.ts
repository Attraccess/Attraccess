/* eslint-disable @typescript-eslint/no-explicit-any */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReceiptItem, ReceiptTransaction, ReceiptUsage } from './email-receipt.types';
import { NotificationRecipient } from '@attraccess/application-models';
import { EmailTemplateType } from '@attraccess/application-models';
import { EmailTemplateService } from './../email-template/email-template.service';
import {
  EMAIL_TEMPLATE_DEFAULTS,
  readDefaultTemplateBody,
  SHIPPED_TRANSLATIONS,
} from './../email-template/email-defaults';
import { EmailService } from './email.service';
import { SmtpDeliveryOutcomeEvent } from './smtp-delivery-outcome.event';
import { inheritTestScope } from './../test-utils/inherit-test-scope';
import { makeUser, setup, TestUser } from './email.service.test-fixture';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

// The instance's time zone is a process setting; the specs choose it here.
let mockZone = 'UTC';
jest.mock('../common/server-time-zone', () => ({ serverTimeZone: () => mockZone }));

describe('EmailService', () => {
  const scope = {
    get setup() {
      return setup;
    },
    get makeUser() {
      return makeUser;
    },
  };

  it('sends username changed email with resolved variables', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ username: 'alice' });

    await service.sendUsernameChangedEmail(user, 'old_alice');

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('alice@example.com');
    expect(callArg.subject).toBe('Username changed for alice');
    expect(callArg.html).toContain('Hello alice');
    expect(callArg.html).toContain('old_alice');
    expect(callArg.html).toContain('alice'); // newUsername also equals current username
    // host.frontend and host.backend both resolve to the single app URL
    expect(callArg.html).toContain('https://frontend.example');
    expect(callArg.attachments).toEqual([
      expect.objectContaining({
        filename: 'logo.png',
        contentType: 'image/png',
        cid: 'attraccess-logo',
        path: expect.stringMatching(/assets\/logo\.png$/),
      }),
    ]);
    expect(callArg.html).toContain('cid:attraccess-logo');
  });

  it.each(['Saw & Co', "O'Brien"])(
    'sends the name %s as plain text in the subject and escaped in the body',
    async (name) => {
      for (const [locale, subject] of [
        ['en', `Username changed for ${name}`],
        ['de', `Benutzername geändert für ${name}`],
      ]) {
        const { service, sendMail } = scope.setup();
        jest.spyOn((service as any).emailTemplateService, 'findOne').mockResolvedValue({
          type: EmailTemplateType.USERNAME_CHANGED,
          subject: '{{t "subject" "Username changed for {username}" username=user.username}}',
          body: '<p>{{user.username}}</p><p>{{t "hello" "Hello {name}" name=user.username}}</p>',
        } as any);
        jest
          .spyOn((service as any).emailTemplateService, 'getTranslationsMap')
          .mockImplementation(async (_type: any, requested: any) =>
            requested === 'de' ? { subject: 'Benutzername geändert für {username}' } : {},
          );

        await service.sendUsernameChangedEmail(scope.makeUser({ username: name, locale }), 'old');

        const mail = sendMail.mock.calls[0][0];
        expect(mail.subject).toBe(subject);
        const escaped = name === 'Saw & Co' ? 'Saw &amp; Co' : 'O&#x27;Brien';
        expect(mail.html).toContain(`<p>${escaped}</p><p>Hello ${escaped}</p>`);
      }
    },
  );

  it.each(['Saw & Co', "O'Brien"])('sends the name %s unchanged in a subject without translation', async (name) => {
    const { service, sendMail } = scope.setup();

    await service.sendUsernameChangedEmail(scope.makeUser({ username: name }), 'old');

    expect(sendMail.mock.calls[0][0].subject).toBe(`Username changed for ${name}`);
  });

  it('sends every subject as one line', async () => {
    const { service, sendMail } = scope.setup();

    await service.sendUsernameChangedEmail(scope.makeUser({ username: 'Saw\r\nBcc: a@b.c' }), 'old');
    await service.deliverEmail(scope.makeUser(), 'Direct\nsubject\u2028here', '<p>Hi</p>');
    // A plugin may leave the subject out.
    await service.deliverEmail(scope.makeUser(), undefined as never, '<p>Hi</p>');

    expect(sendMail.mock.calls.map(([mail]) => mail.subject)).toEqual([
      'Username changed for Saw Bcc: a@b.c',
      'Direct subject here',
      '',
    ]);
  });

  it('puts first name, last name and display name into the template context', async () => {
    const { service, sendMail } = scope.setup();

    await service.sendUsernameChangedEmail(
      scope.makeUser({ username: 'ada', firstName: ' Ada ', lastName: 'Lovelace' }),
      'old_ada',
    );
    await service.sendUsernameChangedEmail(scope.makeUser({ username: 'bob' }), 'old_bob');

    const [named, unnamed] = (sendMail as jest.Mock).mock.calls.map(([mail]) => mail.html as string);
    expect(named).toContain('Name: Ada Lovelace');
    expect(unnamed).toContain('Name: bob');
  });

  it('sends verification email with correct URL', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ email: 'bob@example.com' });
    const token = 'verify-token-123';

    await service.sendVerificationEmail(user, token);

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('bob@example.com');
    expect(callArg.subject).toContain('Verify bob@example.com');
    expect(callArg.html).toMatch(
      /https:\/\/frontend\.example\/verify-email\?email(?:=|&#x3D;)bob%40example\.com(?:&|&amp;)token(?:=|&#x3D;)verify-token-123/,
    );
  });

  it('sends password reset email with correct URL', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ id: 42, email: 'charlie@example.com' });
    const token = 'reset-token-XYZ';

    await service.sendPasswordResetEmail(user, token);

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('charlie@example.com');
    expect(callArg.subject).toContain('Reset password for charlie@example.com');
    expect(callArg.html).toMatch(
      /https:\/\/frontend\.example\/reset-password\?userId(?:=|&#x3D;)42(?:&|&amp;)token(?:=|&#x3D;)reset-token-XYZ/,
    );
  });

  it('sends the link to set a password to a user whose SSO sign-in was removed', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ id: 42, email: 'charlie@example.com' });

    await service.sendSsoAccessRemovedEmail(user, 'reset-token-XYZ');

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('charlie@example.com');
    expect(callArg.subject).toBe('Set a password for your account');
    expect(callArg.html).toMatch(
      /https:\/\/frontend\.example\/reset-password\?userId(?:=|&#x3D;)42(?:&|&amp;)token(?:=|&#x3D;)reset-token-XYZ/,
    );
  });

  it('bubbles up errors when sending fails', async () => {
    const { service, sendMail } = scope.setup();
    (sendMail as jest.Mock).mockRejectedValueOnce(new Error('SMTP down'));
    const user = scope.makeUser();

    await expect(service.sendVerificationEmail(user, 'tok')).rejects.toThrow('SMTP down');
  });

  describe('SMTP outcome for the system alert (ATT-1164)', () => {
    it('announces a sent email', async () => {
      const { service, events } = scope.setup();

      await service.sendVerificationEmail(scope.makeUser(), 'tok');

      expect(events.emit).toHaveBeenCalledWith('email.smtp.delivery', new SmtpDeliveryOutcomeEvent(true));
    });

    it('announces a transport failure with its code and still throws', async () => {
      const { service, sendMail, events } = scope.setup();
      (sendMail as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('Invalid login: 535'), { code: 'EAUTH' }));

      await expect(service.sendVerificationEmail(scope.makeUser(), 'tok')).rejects.toThrow('Invalid login');

      expect(events.emit).toHaveBeenCalledWith('email.smtp.delivery', new SmtpDeliveryOutcomeEvent(false, 'EAUTH'));
    });

    it('does not announce a refused recipient', async () => {
      const { service, sendMail, events } = scope.setup();
      (sendMail as jest.Mock).mockRejectedValueOnce(
        Object.assign(new Error('550 no such user'), { code: 'EENVELOPE' }),
      );

      await expect(service.sendVerificationEmail(scope.makeUser(), 'tok')).rejects.toThrow();

      expect(events.emit).not.toHaveBeenCalled();
    });

    it('never counts the email of a system alert', async () => {
      const { service, sendMail, events } = scope.setup();
      (sendMail as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('down'), { code: 'ECONNREFUSED' }));

      await expect(service.deliverEmail(scope.makeUser(), 'Alert', '<p/>', undefined, false)).rejects.toThrow();
      await service.deliverEmail(scope.makeUser(), 'Alert', '<p/>', undefined, false);

      expect(events.emit).not.toHaveBeenCalled();
    });
  });

  it('sends billing transaction summary email with expected context', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ id: 7, username: 'dana', email: 'dana@example.com', creditBalance: 1234 });

    const transaction: Partial<ReceiptTransaction> = {
      id: 99,
      userId: 7,
      amount: -345, // charged 345 credits
      items: [
        { name: 'PER_SESSION', unitPrice: 100, quantity: 1 },
        { name: 'PER_MINUTE', unitPrice: 5, quantity: 70 },
        { name: 'BILLING_FACTOR', unitPrice: -55, quantity: 1 },
      ] as unknown as ReceiptItem[],
    };

    const usage: Partial<ReceiptUsage> = {
      startTime: new Date('2024-01-01T10:00:00Z'),
      endTime: new Date('2024-01-01T11:10:00Z'),
      usageInMinutes: 999, // The settled item quantity, not a recalculation, is authoritative.
      resource: { id: 3, name: 'Laser Cutter' },
      user,
    };

    await service.sendResourceUsageBillingSummaryEmail(
      user,
      transaction as ReceiptTransaction,
      usage as ReceiptUsage,
      2,
    );

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('dana@example.com');
    expect(callArg.subject).toContain('Laser Cutter');
    expect(callArg.html).toContain('dana');
    expect(callArg.html).toContain('Laser Cutter');
    expect(callArg.html).toContain('70');
    // With minor unit 2, amounts are converted to user currency strings
    expect(callArg.html).toContain('3.45');
    expect(callArg.html).toContain('12.34');
    expect(callArg.html).not.toContain('999');
  });

  it('names the inviter of a project invitation without their e-mail address (ATT-1449)', async () => {
    const { service } = scope.setup();
    const sendEmail = jest.spyOn(service as any, 'sendEmail').mockResolvedValue(undefined);
    const inviter = { username: 'ada', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' };

    await service.sendProjectInvitationEmail(
      scope.makeUser({ id: 2, username: 'bob', email: 'bob@example.com' }),
      { id: 9, name: 'Thesis', description: null },
      { id: 1, inviter, requestedRole: 'member' },
    );

    const context = sendEmail.mock.calls[0][2] as { inviter: Record<string, unknown> };
    expect(context.inviter).toEqual({
      username: 'ada',
      firstName: 'Ada',
      lastName: 'Lovelace',
      displayName: 'Ada Lovelace',
    });
    expect(JSON.stringify(context)).not.toContain('ada@example.com');
  });

  describe('project invitation role (ATT-1524)', () => {
    const roleSentTo = async (locale: string, requestedRole = 'viewer') => {
      const { service } = scope.setup();
      const sendEmail = jest.spyOn(service as any, 'sendEmail').mockResolvedValue(undefined);
      await service.sendProjectInvitationEmail(
        scope.makeUser({ id: 2, username: 'bob', email: 'bob@example.com', locale }),
        { id: 9, name: 'Thesis', description: null },
        { id: 1, inviter: { username: 'ada' }, requestedRole },
      );
      return (sendEmail.mock.calls[0][2] as { invitation: { role: string } }).invitation.role;
    };

    it('names the role in German for a German recipient, as the web app does', async () => {
      expect(await roleSentTo('de')).toBe('Betrachter');
    });

    it('keeps the role in English for an English recipient', async () => {
      expect(await roleSentTo('en')).toBe('viewer');
    });

    it('passes a role it has no name for through', async () => {
      expect(await roleSentTo('de', 'member')).toBe('member');
    });
  });

  describe('notification preferences link of the layout (ATT-1524)', () => {
    it.each([
      ['de', 'Benachrichtigungseinstellungen'],
      ['en', 'Notification preferences'],
    ])('labels the footer link of a %s recipient', async (locale, label) => {
      const { service } = scope.setup();
      const context = await service.getBaseContext(scope.makeUser({ id: 2, locale }));
      expect(context.host.notificationPreferencesLabel).toBe(label);
    });
  });

  it('sends resource takeover email with expected context', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ id: 2, username: 'bob', email: 'bob@example.com' });

    await service.sendResourceTakeoverEmail(user, { id: 4, name: 'Laser Cutter' }, { actorName: 'alice' });

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('bob@example.com');
    expect(callArg.subject).toBe('Laser Cutter was taken over');
    expect(callArg.html).toContain('Hello bob');
    expect(callArg.html).toContain('alice took over Laser Cutter');
    expect(callArg.html).toContain('https://frontend.example/resources/4');
  });

  it('sends access change email with title, body and resolved URL', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ username: 'dana', email: 'dana@example.com' });

    await service.sendAccessChangeEmail(user, {
      title: 'Your resource access changed',
      body: 'You were made an introducer for resource "Laser Cutter".',
      url: '/resources/7',
    });

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('dana@example.com');
    expect(callArg.subject).toBe('Your resource access changed');
    expect(callArg.html).toContain('Hello dana');
    expect(callArg.html).toContain('You were made an introducer for resource &quot;Laser Cutter&quot;.');
    expect(callArg.html).toContain('https://frontend.example/resources/7');
  });

  it('loads a full recipient before sending access-change email for id-only notification recipients', async () => {
    const { service, sendMail, recipients } = scope.setup();
    recipients.findById.mockResolvedValue(scope.makeUser({ id: 7, username: 'riley', email: 'riley@example.com' }));

    await service.sendAccessChangeEmail({ id: 7 } as NotificationRecipient, {
      title: 'Your group access changed',
      body: 'You received an introduction for group "Wood shop".',
      url: '/resource-groups/5',
    });

    expect(recipients.findById).toHaveBeenCalledWith(7);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('riley@example.com');
    expect(callArg.html).toContain('Hello riley');
    expect(callArg.html).toContain('https://frontend.example/resource-groups/5');
  });

  it('escapes a resource name in the access change email body (#2313)', async () => {
    const { service, sendMail } = scope.setup();

    await service.sendAccessChangeEmail(scope.makeUser({ username: 'dana' }), {
      title: 'Your resource access changed',
      body: 'You received an introduction for resource "<b>Saw & Co</b>".',
      url: '/resources/7',
    });

    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.html).toContain('&quot;&lt;b&gt;Saw &amp; Co&lt;/b&gt;&quot;');
    expect(callArg.html).not.toContain('<b>Saw');
  });

  it('keeps the shipped access-change template on the escaping {{accessChange.body}} (#2313)', () => {
    const template = readFileSync(
      join(__dirname, '..', 'assets', 'email-defaults', 'templates', 'access-change.mjml'),
      'utf8',
    );

    expect(template).toContain('{{accessChange.body}}');
    expect(template).not.toContain('{{{accessChange.body}}}');
  });

  it('sends resource session ended email with resource URL and actor context', async () => {
    const { service, sendMail } = scope.setup();
    const user = scope.makeUser({ id: 7, username: 'dana', email: 'dana@example.com' });

    await service.sendResourceSessionEndedEmail(
      user,
      { id: 3, name: 'Laser Cutter' },
      {
        id: 99,
        endedAt: new Date('2026-01-01T12:00:00.000Z'),
        endedBy: 'alice',
      },
    );

    expect(sendMail).toHaveBeenCalledTimes(1);
    const callArg = (sendMail as jest.Mock).mock.calls[0][0];
    expect(callArg.to).toBe('dana@example.com');
    expect(callArg.subject).toBe('Laser Cutter session ended');
    expect(callArg.html).toContain('Hello dana');
    expect(callArg.html).toContain('alice ended your session on Laser Cutter');
    expect(callArg.html).toContain('https://frontend.example/resources/3');
  });

  describe('the end time of a session-ended email', () => {
    beforeEach(() => {
      mockZone = 'Europe/Berlin';
    });
    afterEach(() => {
      mockZone = 'UTC';
    });

    // The shipped template and translations, so the "Ended at" line and its {{#if}} are the real ones.
    const send = async (user: TestUser, endedAt: Date | string | null) => {
      const type = EmailTemplateType.RESOURCE_SESSION_ENDED;
      const { service, sendMail, emailTemplateService } = scope.setup();
      emailTemplateService.findOne.mockResolvedValue({
        type,
        subject: EMAIL_TEMPLATE_DEFAULTS[type].subject,
        body: readDefaultTemplateBody(type),
      });
      emailTemplateService.getTranslationsMap.mockResolvedValue(
        Object.fromEntries(
          SHIPPED_TRANSLATIONS.filter((row) => row.templateType === type && row.locale === user.locale).map((row) => [
            row.key,
            row.value,
          ]),
        ),
      );
      await service.sendResourceSessionEndedEmail(
        user,
        { id: 3, name: 'Laser Cutter' },
        { id: 99, endedAt, endedBy: 'alice' },
      );
      return (sendMail as jest.Mock).mock.calls[0][0].html as string;
    };

    it.each([
      {
        endedAt: new Date('2026-01-01T12:00:00.000Z'),
        locale: 'en',
        dateTimeLocale: null,
        text: 'Ended at: 1 Jan 2026, 13:00 CET',
      },
      {
        endedAt: '2026-01-01T12:00:00.000Z',
        locale: 'en',
        dateTimeLocale: null,
        text: 'Ended at: 1 Jan 2026, 13:00 CET',
      },
      {
        endedAt: '2026-07-01T12:00:00.000Z',
        locale: 'de',
        dateTimeLocale: null,
        text: 'Beendet am: 01.07.2026, 14:00 MESZ',
      },
      {
        endedAt: '2026-01-01T12:00:00.000Z',
        locale: 'de',
        dateTimeLocale: 'en-US',
        // ICU puts a narrow no-break space before PM; the check reads it as a space.
        text: 'Beendet am: 01/01/2026, 01:00 PM GMT+1',
      },
    ])(
      'reads $text for $locale and the formatting locale $dateTimeLocale',
      async ({ endedAt, locale, dateTimeLocale, text }) => {
        const html = await send(scope.makeUser({ locale, dateTimeLocale } as Partial<TestUser>), endedAt);

        expect(html.replace(/\u202f/g, ' ')).toContain(text);
        expect(html).not.toMatch(/2026-0[17]-01T/);
      },
    );

    it('leaves the line out when the session has no end time', async () => {
      const html = await send(scope.makeUser({ locale: 'en' } as Partial<TestUser>), null);

      expect(html).toContain('Laser Cutter');
      expect(html).not.toContain('Ended at');
    });
  });

  describe('sendResourceHealthChangedEmail', () => {
    const sendResourceHealthChangedEmailScope = inheritTestScope(
      {
        get setup() {
          return scope.setup;
        },
        get makeUser() {
          return scope.makeUser;
        },
      },
      scope,
    );

    it('passes isDegraded=true and headerColor for unhealthy status', async () => {
      const { service, sendMail } = sendResourceHealthChangedEmailScope.setup();
      const user = sendResourceHealthChangedEmailScope.makeUser({ email: 'alice@example.com' });

      await service.sendResourceHealthChangedEmail(
        user,
        { id: 1, name: 'Laser Cutter' },
        {
          status: 'unhealthy' as never,
          previousStatus: 'healthy' as never,
          reason: 'sensor offline',
          identifier: 'laser.temperature',
        },
      );

      const { html } = (sendMail as jest.Mock).mock.calls[0][0];
      expect(html).toContain('Degraded');
      expect(html).not.toContain('Recovered');
      expect(html).toContain('unhealthy');
      expect(html).toContain('https://frontend.example/resources/1');
    });

    it('passes isDegraded=false for healthy status', async () => {
      const { service, sendMail } = sendResourceHealthChangedEmailScope.setup();
      const user = sendResourceHealthChangedEmailScope.makeUser({ email: 'alice@example.com' });

      await service.sendResourceHealthChangedEmail(
        user,
        { id: 2, name: 'Laser Cutter' },
        {
          status: 'healthy' as never,
          previousStatus: 'unhealthy' as never,
          reason: null,
          identifier: 'laser.temperature',
        },
      );

      const { html } = (sendMail as jest.Mock).mock.calls[0][0];
      expect(html).toContain('Recovered');
      expect(html).not.toContain('Degraded');
    });

    it('skips send when user has no email', async () => {
      const { service, sendMail } = sendResourceHealthChangedEmailScope.setup();
      await service.sendResourceHealthChangedEmail(
        { email: null } as never,
        { id: 1, name: 'X' },
        {
          status: 'unhealthy' as never,
          previousStatus: null,
          reason: null,
          identifier: 'x',
        },
      );
      expect(sendMail).not.toHaveBeenCalled();
    });
  });

  describe('sendUserRetrainingEmail', () => {
    const sendUserRetrainingEmailScope = inheritTestScope(
      {
        get setup() {
          return scope.setup;
        },
        get makeUser() {
          return scope.makeUser;
        },
      },
      scope,
    );

    it('sets isAge=true for age reason', async () => {
      const { service, sendMail } = sendUserRetrainingEmailScope.setup();
      const user = sendUserRetrainingEmailScope.makeUser({ email: 'bob@example.com' });

      await service.sendUserRetrainingEmail(
        user,
        { id: 5, name: 'Printer', isGroup: false },
        {
          reason: 'age',
          blocksAccess: true,
        },
      );

      const { html } = (sendMail as jest.Mock).mock.calls[0][0];
      expect(html).toContain('Age reason');
      expect(html).not.toContain('Inactivity reason');
      expect(html).toContain('Access blocked');
      expect(html).toContain('https://frontend.example/resources/5');
    });

    it('sets isInactivity=true for inactivity reason', async () => {
      const { service, sendMail } = sendUserRetrainingEmailScope.setup();
      const user = sendUserRetrainingEmailScope.makeUser({ email: 'bob@example.com' });

      await service.sendUserRetrainingEmail(
        user,
        { id: 3, name: 'Printer', isGroup: false },
        {
          reason: 'inactivity',
          blocksAccess: false,
        },
      );

      const { html } = (sendMail as jest.Mock).mock.calls[0][0];
      expect(html).toContain('Inactivity reason');
      expect(html).not.toContain('Age reason');
      expect(html).not.toContain('Access blocked');
    });

    it('sets both flags false for null reason', async () => {
      const { service, sendMail } = sendUserRetrainingEmailScope.setup();
      const user = sendUserRetrainingEmailScope.makeUser({ email: 'bob@example.com' });

      await service.sendUserRetrainingEmail(
        user,
        { id: 3, name: 'Printer', isGroup: false },
        {
          reason: null,
          blocksAccess: false,
        },
      );

      const { html } = (sendMail as jest.Mock).mock.calls[0][0];
      expect(html).toContain('Default reason');
    });
  });

  describe('sendResourceUsageNoteEmail', () => {
    const sendResourceUsageNoteEmailScope = inheritTestScope(
      {
        get setup() {
          return scope.setup;
        },
        get makeUser() {
          return scope.makeUser;
        },
      },
      scope,
    );

    it('sets isStart=true for start phase', async () => {
      const { service, sendMail } = sendResourceUsageNoteEmailScope.setup();
      const user = sendResourceUsageNoteEmailScope.makeUser({ email: 'carol@example.com' });

      await service.sendResourceUsageNoteEmail(
        user,
        { id: 7, name: 'CNC' },
        {
          content: 'Blade worn',
          phase: 'start',
          authorName: 'alice',
        },
      );

      const { html } = (sendMail as jest.Mock).mock.calls[0][0];
      expect(html).toContain('Start note');
      expect(html).not.toContain('End note');
      expect(html).toContain('Blade worn');
      expect(html).toContain('alice');
    });

    it('sets isStart=false for end phase', async () => {
      const { service, sendMail } = sendResourceUsageNoteEmailScope.setup();
      const user = sendResourceUsageNoteEmailScope.makeUser({ email: 'carol@example.com' });

      await service.sendResourceUsageNoteEmail(
        user,
        { id: 7, name: 'CNC' },
        {
          content: 'All good',
          phase: 'end',
          authorName: 'bob',
        },
      );

      const { html } = (sendMail as jest.Mock).mock.calls[0][0];
      expect(html).toContain('End note');
      expect(html).not.toContain('Start note');
    });
  });

  describe('{{t}} Handlebars helper', () => {
    const setupT = (translationsMap: Record<string, string> = {}, templateBody?: string) => {
      const base = scope.setup();
      const body =
        templateBody ??
        '<mjml><mj-body><mj-section><mj-column>' +
          "<mj-text>{{t 'greeting' 'Hello {name}!' name=user.username}}</mj-text>" +
          '</mj-column></mj-section></mj-body></mjml>';

      base.emailTemplateService.findOne.mockImplementation((type: EmailTemplateType) => {
        if (type === EmailTemplateType.VERIFY_EMAIL) {
          return Promise.resolve({ type, subject: 'Test', body });
        }
        return Promise.reject(new Error('Unexpected template type'));
      });
      base.emailTemplateService.getTranslationsMap.mockResolvedValue(translationsMap);
      return base;
    };
    const tHandlebarsHelperScope = inheritTestScope(
      {
        get setupT() {
          return setupT;
        },
        get makeUser() {
          return scope.makeUser;
        },
      },
      scope,
    );

    it('interpolates {var} placeholders from hash args using the default value', async () => {
      const { service, sendMail } = tHandlebarsHelperScope.setupT({});
      await service.sendVerificationEmail(
        tHandlebarsHelperScope.makeUser({ username: 'alice', email: 'alice@example.com' }),
        'tok',
      );
      const html = (sendMail as jest.Mock).mock.calls[0][0].html;
      expect(html).toContain('Hello alice!');
    });

    it('uses the system default for mail without a user locale and keeps explicit user locales', async () => {
      const { service, sendMail, settingsService, emailTemplateService } = tHandlebarsHelperScope.setupT();
      settingsService.resolveLanguage.mockImplementation(async (locale) => locale ?? 'de');
      settingsService.getDefaultLanguage.mockResolvedValue('de');
      emailTemplateService.getTranslationsMap.mockImplementation(async (_type, locale) =>
        locale === 'de' ? { greeting: 'Hallo {name}!' } : {},
      );
      await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser(), 'tok');
      expect(sendMail.mock.calls[0][0].html).toContain('Hallo alice!');
      await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser({ locale: 'en' }), 'tok');
      expect(sendMail.mock.calls[1][0].html).toContain('Hello alice!');
    });

    it('falls back to the system translation for unsupported locales but keeps custom translations', async () => {
      const { service, sendMail, settingsService, emailTemplateService } = tHandlebarsHelperScope.setupT();
      settingsService.getDefaultLanguage.mockResolvedValue('de');
      emailTemplateService.getTranslationsMap.mockImplementation(async (_type, locale) =>
        locale === 'de' ? { greeting: 'Hallo {name}!' } : locale === 'it' ? { greeting: 'Ciao {name}!' } : {},
      );
      emailTemplateService.getExactTranslationsMap.mockImplementation(async (_type, locale) =>
        locale === 'it-it' ? { greeting: 'Ciao regionale {name}!' } : {},
      );
      for (const locale of ['fr-FR', 'en-!!!', 'it', 'it-it']) {
        await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser({ locale }), 'tok');
      }
      expect(sendMail.mock.calls[0][0].html).toContain('Hallo alice!');
      expect(sendMail.mock.calls[1][0].html).toContain('Hallo alice!');
      expect(sendMail.mock.calls[2][0].html).toContain('Ciao alice!');
      expect(sendMail.mock.calls[3][0].html).toContain('Ciao regionale alice!');
      settingsService.getDefaultLanguage.mockResolvedValue('en');
      await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser({ locale: 'fr' }), 'tok');
      expect(sendMail.mock.calls[4][0].html).toContain('Hello alice!');
      await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser({ locale: 'de-u-ca-ca-12' }), 'tok');
      expect(sendMail.mock.calls[5][0].html).toContain('Hello alice!');
    });

    it('uses DB translation over default and still interpolates {var}', async () => {
      const { service, sendMail } = tHandlebarsHelperScope.setupT({ greeting: 'Hallo {name}!' });
      await service.sendVerificationEmail(
        tHandlebarsHelperScope.makeUser({ username: 'alice', email: 'alice@example.com' }),
        'tok',
      );
      const html = (sendMail as jest.Mock).mock.calls[0][0].html;
      expect(html).toContain('Hallo alice!');
      expect(html).not.toContain('Hello alice!');
    });

    it.each([undefined, '', 'Hoi {name}!'])(
      'preserves canonical regional translations with exact-tag override %s',
      async (exactGreeting) => {
        const { service, sendMail, emailTemplateService } = tHandlebarsHelperScope.setupT();
        const rows = [
          { locale: 'de', key: 'greeting', value: 'Hallo {name}!' },
          { locale: 'de', key: 'footer', value: 'Basis' },
          { locale: 'de-CH', key: 'greeting', value: 'Grüezi {name}!' },
          { locale: 'de-CH', key: 'footer', value: 'Schweiz' },
          ...(exactGreeting === undefined ? [] : [{ locale: 'de-ch', key: 'greeting', value: exactGreeting }]),
        ];
        const translations = new EmailTemplateService(
          {
            findTranslations: jest.fn(async (_type: string, locale: string) =>
              rows.filter((row) => row.locale === locale),
            ),
          } as never,
          {} as never,
          {} as never,
        );
        emailTemplateService.getTranslationsMap.mockImplementation(translations.getTranslationsMap.bind(translations));
        emailTemplateService.getExactTranslationsMap.mockImplementation(
          translations.getExactTranslationsMap.bind(translations),
        );
        emailTemplateService.findOne.mockResolvedValue({
          type: EmailTemplateType.VERIFY_EMAIL,
          subject: "{{t 'greeting' 'Hello {name}!' name=user.username}}",
          body: "{{t 'footer' 'Footer'}}",
        });
        await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser({ locale: 'de-ch' }), 'tok');
        expect(sendMail.mock.calls[0][0].subject).toBe(exactGreeting ? 'Hoi alice!' : 'Grüezi alice!');
        expect(sendMail.mock.calls[0][0].html).toBe('Schweiz');
      },
    );

    it('leaves unresolved {var} literals intact when hash arg is missing', async () => {
      const { service, sendMail } = tHandlebarsHelperScope.setupT(
        {},
        '<mjml><mj-body><mj-section><mj-column>' +
          "<mj-text>{{t 'k' 'Value: {missing}'}}</mj-text>" +
          '</mj-column></mj-section></mj-body></mjml>',
      );
      await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser(), 'tok');
      const html = (sendMail as jest.Mock).mock.calls[0][0].html;
      expect(html).toContain('{missing}');
    });

    it('escapes HTML-dangerous characters in interpolated values', async () => {
      const { service, sendMail } = tHandlebarsHelperScope.setupT({});
      await service.sendVerificationEmail(
        tHandlebarsHelperScope.makeUser({ username: '<script>alert(1)</script>' }),
        'tok',
      );
      const html = (sendMail as jest.Mock).mock.calls[0][0].html;
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;');
    });

    it('does not double-escape HTML tags present in the translation string itself', async () => {
      const { service, sendMail } = tHandlebarsHelperScope.setupT({ greeting: '<strong>{name}</strong>' });
      await service.sendVerificationEmail(tHandlebarsHelperScope.makeUser({ username: 'alice' }), 'tok');
      const html = (sendMail as jest.Mock).mock.calls[0][0].html;
      expect(html).toContain('<strong>alice</strong>');
      expect(html).not.toContain('&lt;strong&gt;');
    });

    it('does not crash when called with one arg (no defaultValue)', async () => {
      const { service, sendMail } = tHandlebarsHelperScope.setupT(
        {},
        '<mjml><mj-body><mj-section><mj-column>' +
          "<mj-text>{{t 'greeting'}}</mj-text>" +
          '</mj-column></mj-section></mj-body></mjml>',
      );
      await expect(service.sendVerificationEmail(tHandlebarsHelperScope.makeUser(), 'tok')).resolves.not.toThrow();
      const html = (sendMail as jest.Mock).mock.calls[0][0].html;
      expect(html).toBeDefined();
    });

    it('falls back to default when DB translation is an empty string', async () => {
      const { service, sendMail } = tHandlebarsHelperScope.setupT({ greeting: '' });
      await service.sendVerificationEmail(
        tHandlebarsHelperScope.makeUser({ username: 'alice', email: 'alice@example.com' }),
        'tok',
      );
      const html = (sendMail as jest.Mock).mock.calls[0][0].html;
      expect(html).toContain('Hello alice!');
    });
  });
});

export type EmailServiceTestScope = {
  setup: () => {
    service: EmailService;
    sendMail: any;
    close: any;
    settingsService: { getUrl: any; getSmtpConfiguration: any; buildSmtpTransportOptions: any };
    emailTemplateService: { findOne: any; getTranslationsMap: any; getExactTranslationsMap: any };
    emailLayoutService: { renderWithTemplate: any };
    recipients: { findOne: any };
  };
  makeUser: (overrides?: Partial<TestUser>) => TestUser;
};
