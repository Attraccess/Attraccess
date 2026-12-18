import { RecoveryNoticesService } from './recovery-notices.service';
import * as de from './recovery-notices.de.json';
import * as en from './recovery-notices.en.json';

// The instance's time zone is a process setting; the specs choose it here.
let mockZone = 'Europe/Berlin';
jest.mock('../../../common/server-time-zone', () => ({ serverTimeZone: () => mockZone }));

const CODE_SHAPED = /\b[A-Z2-9]{5}-?[A-Z2-9]{5}\b/;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('RecoveryNoticesService', () => {
  const dispatch = {
    sendSecurityNotice: jest.fn().mockResolvedValue(undefined),
    dispatch: jest.fn().mockResolvedValue(undefined),
  };
  const securityEmail = { send: jest.fn().mockResolvedValue(undefined) };
  const settings = { resolveLanguage: jest.fn(async (locale?: string) => (locale?.startsWith('de') ? 'de' : 'en')) };
  const people = new Map<number, { id: number; email: string; locale: string; dateTimeLocale?: string | null }>([
    [2, { id: 2, email: 'two@example.test', locale: 'en' }],
    [3, { id: 3, email: 'three@example.test', locale: 'de' }],
    [4, { id: 4, email: 'four@example.test', locale: 'de', dateTimeLocale: 'en-GB' }],
  ]);
  const directory = { findById: jest.fn(async (id: number) => people.get(id) ?? null) };
  const service = new RecoveryNoticesService(
    dispatch as never,
    securityEmail as never,
    settings as never,
    directory as never,
  );
  const admin = { id: 1, displayName: 'Ada Admin' };
  const at = new Date('2026-12-01T10:00:00Z');

  beforeEach(() => {
    jest.clearAllMocks();
    mockZone = 'Europe/Berlin';
  });

  describe('catalogs', () => {
    it('have the same keys and the same placeholders in English and German', () => {
      const english = Object.entries(en).filter(([key]) => key !== 'default');
      const german = Object.entries(de).filter(([key]) => key !== 'default');
      expect(german.map(([key]) => key).sort()).toEqual(english.map(([key]) => key).sort());
      for (const [key, text] of english) {
        expect(placeholders((de as Record<string, string>)[key])).toEqual(placeholders(text as string));
      }
    });

    it('never mention a code to enter or a placeholder for one', () => {
      for (const text of Object.values({ ...en, ...de })) {
        if (typeof text === 'string') expect(text).not.toMatch(/\{code\}/i);
      }
    });
  });

  describe('userWasReset', () => {
    it('names the administrator and the date in the language of the user', async () => {
      await service.userWasReset(2, admin, at);
      await service.userWasReset(3, admin, at);

      const [english, german] = dispatch.sendSecurityNotice.mock.calls;
      expect(english[1]).toEqual({
        title: 'Your two-factor sign-in was reset',
        body: expect.stringContaining('administrator Ada Admin on 1 Dec 2026, 11:00 CET'),
        dedupeKey: 'two-factor-reset-2',
      });
      expect(german[1].title).toBe('Deine Zwei-Faktor-Anmeldung wurde zurückgesetzt');
      expect(german[1].body).toContain('01.12.2026, 11:00 MEZ');
      expect(german[1].body).toContain('Ada Admin');
    });

    it('names the time of day too, in the format of the date/time locale the user chose', async () => {
      await service.userWasReset(4, admin, at);

      expect(dispatch.sendSecurityNotice.mock.calls[0][1].body).toContain('01/12/2026, 11:00 CET');
    });

    it('says the server did it when the server CLI issued the code', async () => {
      await service.userWasReset(2, null, at);

      const { body } = dispatch.sendSecurityNotice.mock.calls[0][1];
      expect(body).toContain('access to the server');
      expect(body).not.toContain('administrator Ada');
      expect(body).toContain('1 Dec 2026, 11:00 CET');
      expect(body).not.toContain(' UTC');
    });

    it('tells nobody about a user that does not exist', async () => {
      await service.userWasReset(99, admin, at);

      expect(dispatch.sendSecurityNotice).not.toHaveBeenCalled();
    });
  });

  describe('the user notices', () => {
    it('tell how many recovery codes are left, and that a new authenticator app was set up', async () => {
      await service.recoveryCodeUsed(2, 4);
      await service.recoveryCompleted(3);

      const [used, completed] = dispatch.sendSecurityNotice.mock.calls;
      expect(used[1].body).toContain('4 recovery codes are left');
      expect(used[1].dedupeKey).toBe('two-factor-code-used-2');
      expect(completed[1].title).toBe('Eine neue Authenticator-App wurde eingerichtet');
    });
  });

  describe('passwordResetBlocked', () => {
    it('sends only the email, with the end of the block, instead of the reset link', async () => {
      await service.passwordResetBlocked(people.get(3) as never, new Date('2026-12-08T10:00:00Z'));

      expect(securityEmail.send).toHaveBeenCalledWith(people.get(3), {
        subject: 'Passwort-Zurücksetzen per E-Mail nicht verfügbar',
        body: expect.stringContaining('08.12.2026, 11:00 MEZ'),
      });
      expect(dispatch.sendSecurityNotice).not.toHaveBeenCalled();
    });

    it('never fails the request when the email cannot be sent', async () => {
      securityEmail.send.mockRejectedValueOnce(new Error('smtp down'));

      await expect(service.passwordResetBlocked(people.get(2) as never, at)).resolves.toBeUndefined();
    });
  });

  describe('tellAdmins', () => {
    const target = { id: 2, username: 'sam', firstName: 'Sam', lastName: 'Sample' };

    it('dispatches an account security notice with texts per recipient language and the actor excluded', async () => {
      await service.tellAdmins('reset', [3, 99], admin, target, 'card_tap');

      const request = dispatch.dispatch.mock.calls[0][0];
      expect(request).toMatchObject({
        category: 'account_security',
        recipients: [people.get(3)],
        actorId: 1,
        url: '/users/2',
        severity: 'warning',
        dedupeKey: 'two-factor-reset-2',
      });
      expect(request.title({ locale: 'en' })).toBe('Two-factor sign-in reset');
      expect(request.body({ locale: 'en' })).toBe(
        'Ada Admin reset the two-factor sign-in of Sam Sample (method: card tap).',
      );
      expect(request.body({ locale: 'de' })).toBe(
        'Ada Admin hat die Zwei-Faktor-Anmeldung von Sam Sample zurückgesetzt (Methode: Kartenabgleich).',
      );
    });

    it('asks for an approval when a request waits, in the email too', async () => {
      await service.tellAdmins('approval-needed', [2], admin, target, 'in_person');

      const request = dispatch.dispatch.mock.calls[0][0];
      expect(request.title({ locale: 'en' })).toBe('Approval needed');
      await request.sendEmail(people.get(3), 'de');
      expect(securityEmail.send).toHaveBeenCalledWith(people.get(3), {
        subject: 'Zustimmung erforderlich',
        body: expect.stringContaining('Ada Admin bittet darum'),
        url: '/users/2',
      });
    });

    it('does nothing when no recipient exists', async () => {
      await service.tellAdmins('reset', [98, 99], admin, target, 'in_person');

      expect(dispatch.dispatch).not.toHaveBeenCalled();
    });
  });

  it('never writes anything that looks like a code into any notice', async () => {
    await service.userWasReset(2, admin, at);
    await service.userWasReset(2, null, at);
    await service.recoveryCodeUsed(3, 9);
    await service.recoveryCompleted(2);
    await service.passwordResetBlocked(people.get(2) as never, at);
    await service.tellAdmins('reset', [2, 3], admin, { id: 4, username: 'x' }, 'in_person');
    await service.tellAdmins('approval-needed', [2, 3], admin, { id: 4, username: 'x' }, 'card_tap');
    const request = dispatch.dispatch.mock.calls[0][0];

    const texts = [
      ...dispatch.sendSecurityNotice.mock.calls.map(([, notice]) => `${notice.title} ${notice.body}`),
      ...securityEmail.send.mock.calls.map(([, notice]) => `${notice.subject} ${notice.body}`),
      ...['en', 'de'].map((locale) => `${request.title({ locale })} ${request.body({ locale })}`),
    ].join('\n');
    expect(texts).not.toMatch(CODE_SHAPED);
  });
});
