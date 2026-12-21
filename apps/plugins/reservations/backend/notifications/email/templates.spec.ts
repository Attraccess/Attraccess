import type { ChangeRequestRow } from '../../storage/change-request-table';
import type { ReservationRow } from '../../storage/reservation-table';
import { defaultSettings } from '../../settings/settings.model';
import { renderEmail } from '../../testing/email-render.test-utils';
import * as lifecycle from '../messages';
import * as changes from '../messages-change';
import * as ops from '../messages-ops';
import { EMAIL_TEMPLATES, PLACEHOLDERS } from './build';
import { PREVIOUS_GERMAN_TEXTS } from './previous-german-texts';

const T_KEY = /\{\{t "([^"]+)"/g;
const PLACEHOLDER = /\{(\w+)\}/g;
const keysOf = (source: string) => [...source.matchAll(T_KEY)].map((m) => m[1]);
const defaultOf = (source: string, key: string) => new RegExp(`\\{\\{t "${key}" "([^"]*)"`).exec(source)?.[1] as string;
const placeholders = (text: string) => [...text.matchAll(PLACEHOLDER)].map((m) => m[1]).sort();

const m = { lang: 'en' as const, timeZone: 'Europe/Berlin', resourceName: 'Laser' };
const r = {
  id: 7,
  userId: 10,
  resourceId: 1,
  startTime: new Date('2026-06-01T12:00:00Z'),
  endTime: new Date('2026-06-01T13:00:00Z'),
  note: 'Rush',
  decisionReason: 'Fine',
  cancelReason: 'Broken',
} as ReservationRow;
const r2 = {
  ...r,
  id: 8,
  startTime: new Date('2026-06-02T08:00:00Z'),
  endTime: new Date('2026-06-02T09:00:00Z'),
} as ReservationRow;
const settings = { ...defaultSettings(1), enabled: true };

const change = { ...r2, id: 5 } as unknown as ChangeRequestRow;
const pending = { ...r, status: 'pending' } as ReservationRow;

/** One call per message builder: the emails the notifier can send. */
const notices = [
  lifecycle.pendingForManagers(m, r, 'Ada'),
  lifecycle.confirmed(m, r, settings, false),
  lifecycle.confirmed(m, r, settings, true),
  lifecycle.rejected(m, r),
  lifecycle.cancelledByManager(m, r),
  lifecycle.endedEarlyByManager(m, r),
  lifecycle.removed(m, r),
  lifecycle.expired(m, r),
  lifecycle.noShow(m, r, settings),
  ops.stillNeeded(m, r),
  ops.reminder24h(m, r, settings),
  ops.maintenanceAffected(m, [r], { startTime: r.startTime, endTime: r.endTime, reason: 'Belt' }),
  ops.maintenanceAffected(m, [r], { startTime: r.startTime, endTime: null, reason: null }),
  ops.healthUnhealthy(m, r, 'Door open'),
  ops.healthRecovered(m, r),
  ops.handover(m, r),
  ops.overrunForHolder(m, r),
  ops.overrunForUser(m, r),
  ops.overrideForHolder(m, r, 'Bob'),
  ops.overrideForManagers(m, r, 'Bob', 'Ada'),
  changes.changed(m, r, r2, 'manager'),
  changes.changed(m, r, r2, 'approved'),
  changes.changed(m, pending, r2, 'holder'),
  changes.changeRequested(m, r, change, 'Ada'),
  changes.changeRefused(m, r, change, 'rejected', 'Too long'),
  changes.changeRefused(m, r, change, 'expired', null),
  changes.changeRefused(m, r, change, 'capacity', null),
  changes.changeRefused(m, r, change, 'disabled', null),
  changes.maintenanceInRequest(m, r, change, { startTime: r.startTime, endTime: r.endTime, reason: null }),
  changes.maintenanceInRequest(m, r, change, { startTime: r.startTime, endTime: null, reason: null }),
  changes.cancelledByHolder(m, r),
  changes.endedByHolder(m, r),
  ops.maintenanceAffected(m, [r, r2], { startTime: r.startTime, endTime: r2.endTime, reason: null }),
];

const paths = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, child]) => paths(child, `${prefix}${key}.`))
    : [prefix.slice(0, -1)];

describe('reservation email templates', () => {
  it('declares every template with a unique id and en and de labels', () => {
    const ids = EMAIL_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of EMAIL_TEMPLATES) {
      expect(template.id).toMatch(/^[a-z0-9][a-z0-9_-]*$/);
      expect(template.label.en && template.label.de).toBeTruthy();
      expect(template.variables).toContain('user.displayName');
      expect(template.subject.length).toBeLessThanOrEqual(255);
      expect(template.body).not.toMatch(/<mjml/);
    }
  });

  it.each(EMAIL_TEMPLATES.map((template) => [template.id, template] as const))(
    '%s: names the bodies it replaces, first the one that differs only in greeting by username',
    (_id, template) => {
      const reworded = ['maintenance-change-request', 'still-needed', 'override-managers'].includes(template.id);
      expect(template.previousBodies).toHaveLength(reworded ? 3 : 1);
      const [previous] = template.previousBodies ?? [];
      expect(template.previousBodies).not.toContain(template.body);
      expect(previous).toBe(template.body.replace('name=user.displayName}}', 'name=user.username}}'));
    },
  );

  it('moves an unedited maintenance-change-request that said "cannot be approved" to the warning', () => {
    const template = EMAIL_TEMPLATES.find(({ id }) => id === 'maintenance-change-request');
    expect(template?.body).toContain('{{t "requested_warning" "The new time you asked for ({newwhen}) overlaps it.');
    expect(template?.body).not.toContain('cannot be approved');
    // The paragraph has a new key, so the German text installs keep for the old one is not used any more.
    expect(template?.translations.de).not.toHaveProperty('requested');
    const shipped = template?.body.replace(
      /\{\{t "requested_warning" "[^"]*"/,
      '{{t "requested" "The new time you asked for ({newwhen}) overlaps it and cannot be approved. Please choose another time."',
    );
    expect(shipped).toContain('cannot be approved');
    expect(template?.previousBodies).toEqual(
      expect.arrayContaining([shipped, shipped?.replace('name=user.displayName}}', 'name=user.username}}')]),
    );
  });

  it('links the override alert to the running booking, and moves an unedited one off the old manage link', () => {
    const template = EMAIL_TEMPLATES.find(({ id }) => id === 'override-managers');
    expect(template?.body).toContain('href="{{host.frontend}}/reservations/{{reservation.id}}"');
    expect(template?.body).not.toContain('/reservations/manage');
    const shipped = template?.body
      .replace('/reservations/{{reservation.id}}"', '/reservations/manage"')
      .replace('{{t "button" "Open booking"}}', '{{t "button" "Open reservations"}}');
    expect(template?.previousBodies).toEqual(
      expect.arrayContaining([shipped, shipped?.replace('name=user.displayName}}', 'name=user.username}}')]),
    );
    expect(template?.previousTranslations?.de).toMatchObject({ button: ['Reservierungen öffnen'] });
    expect(template?.translations.de).toMatchObject({ button: 'Reservierung öffnen' });
  });

  describe('still-needed asks "Are you still coming?" (ATT-1694)', () => {
    const template = EMAIL_TEMPLATES.find(({ id }) => id === 'still-needed');
    const OLD_BODY_EN =
      'Your booking of <strong>{resource}</strong> for {when} starts within the next two days. Please tell us whether you still need it. If you do not answer, the booking stays.';
    const OLD_BODY_DE =
      'Ihre Reservierung von <strong>{resource}</strong> für {when} beginnt in den nächsten zwei Tagen. Bitte geben Sie uns Bescheid, ob Sie sie noch brauchen. Ohne Antwort bleibt die Reservierung bestehen.';
    const shipped = (greeting: string) =>
      template?.body
        .replace(/\{\{t "body" "[^"]*"/, `{{t "body" "${OLD_BODY_EN}"`)
        .replace(`{{t "button_keep" "Yes, I'm coming"}}`, '{{t "button_keep" "Keep booking"}}')
        .replace('name=user.displayName}}', `name=${greeting}}}`);

    it('ships the new question, confirm button and label in English and German', () => {
      expect(template?.label).toEqual({
        en: 'Reminder 48 h before: are you still coming?',
        de: 'Erinnerung 48 Std. vorher: Kommen Sie noch?',
      });
      const mail = (lang: 'en' | 'de') => renderEmail(ops.stillNeeded({ ...m, lang }, r).email, lang);
      expect(mail('en').subject).toBe('Are you still coming? Laser');
      expect(mail('en').text).toContain('Are you still coming? Confirm that you still need it, or cancel it');
      expect(mail('en').text).toContain("Yes, I'm coming");
      expect(mail('en').text).not.toContain('Keep booking');
      expect(mail('de').subject).toBe('Kommen Sie noch? Laser');
      expect(mail('de').text).toContain('Kommen Sie noch? Bestätigen Sie, dass Sie sie noch brauchen');
      expect(mail('de').text).toContain('Ja, ich komme');
      expect(mail('de').hrefs).toEqual([
        'https://app.test/reservations/7?action=keep',
        'https://app.test/reservations/7?action=cancel',
      ]);
    });

    it('moves an unedited installed body, with either greeting, to the new one', () => {
      expect(shipped('user.displayName')).toContain('Keep booking');
      expect(template?.previousBodies).toEqual(
        expect.arrayContaining([shipped('user.displayName'), shipped('user.username')]),
      );
      expect(template?.previousBodies).not.toContain(template?.body);
    });

    it('moves an unedited installed subject and German texts, keeping the key of each', () => {
      expect(template?.previousSubjects).toEqual([
        '{{t "subject" "Do you still need {resource}?" resource=resource.name}}',
      ]);
      expect(template?.previousTranslations?.de).toMatchObject({
        subject: expect.arrayContaining(['Brauchst du {resource} noch?', 'Brauchen Sie {resource} noch?']),
        body: expect.arrayContaining([OLD_BODY_DE]),
        button_keep: ['Reservierung behalten'],
      });
      expect(template?.translations.de).toMatchObject({
        subject: 'Kommen Sie noch? {resource}',
        button_keep: 'Ja, ich komme',
        button_cancel: 'Reservierung stornieren',
      });
    });

    it('declares no earlier subject for templates whose subject never changed', () => {
      const others = EMAIL_TEMPLATES.filter(({ id }) => id !== 'still-needed');
      for (const other of others) expect(other.previousSubjects).toBeUndefined();
    });
  });

  it.each(EMAIL_TEMPLATES.map((template) => [template.id, template] as const))(
    '%s: German covers exactly the English keys and uses the same placeholders',
    (_id, template) => {
      const source = `${template.subject}\n${template.body}`;
      const keys = keysOf(source);
      expect(Object.keys(template.translations.de).sort()).toEqual([...new Set(keys)].sort());
      for (const key of keys) {
        const en = defaultOf(source, key);
        expect(placeholders(template.translations.de[key])).toEqual(placeholders(en));
        for (const name of placeholders(en).filter(() => key !== 'greeting'))
          expect(PLACEHOLDERS).toHaveProperty([name]);
      }
    },
  );

  it('is fed by a notice builder for every template, and each builder provides every variable its template reads', () => {
    expect(new Set(notices.map((notice) => notice.email.template))).toEqual(
      new Set(EMAIL_TEMPLATES.map((template) => template.id)),
    );
    for (const notice of notices) {
      const template = EMAIL_TEMPLATES.find((candidate) => candidate.id === notice.email.template);
      const provided = new Set(paths(notice.email.variables));
      const missing = (template?.variables ?? []).filter(
        (name) => !name.startsWith('user.') && !name.startsWith('host.') && !provided.has(name),
      );
      expect(missing).toEqual([]);
    }
  });

  it('renders every notice in English and German without leftover placeholders or markup errors', () => {
    for (const notice of notices) {
      for (const lang of ['en', 'de'] as const) {
        const mail = renderEmail(notice.email, lang);
        expect(mail.subject).not.toMatch(/[{}]/);
        expect(mail.text).not.toMatch(/\{\w+\}|undefined|\[object/);
        expect(mail.text).toContain('Laser');
        for (const href of mail.hrefs) expect(href).toMatch(/^https:\/\/app\.test\/reservations/);
      }
    }
  });

  it('shows the matching branch of conditional paragraphs', () => {
    const text = (index: number, lang: 'en' | 'de' = 'en') => renderEmail(notices[index].email, lang).text;
    expect(text(1)).toContain('is confirmed');
    expect(text(1)).not.toContain('Comment:');
    expect(text(2)).toContain('was approved');
    expect(text(2)).toContain('Comment: Fine');
    expect(text(11)).toContain('until');
    expect(text(12)).toContain('no end announced yet');
    expect(text(12)).not.toContain('Reason:');
    expect(text(2, 'de')).toContain('wurde genehmigt');
  });

  it('names old and new time and who changed the booking', () => {
    const [first] = [notices.findIndex((notice) => notice.email.template === 'changed')];
    const text = (index: number, lang: 'en' | 'de' = 'en') => renderEmail(notices[first + index].email, lang).text;
    expect(text(0)).toContain('A manager changed your booking');
    expect(text(0)).toContain('New time: Mon, 1 Jun 2026, 14:00 CEST – 15:00');
    expect(text(0)).toContain('Before: Tue, 2 Jun 2026, 10:00 CEST – 11:00');
    expect(text(0)).not.toContain('waits for approval');
    expect(text(1)).toContain('was approved');
    expect(text(1)).toContain('Comment: Fine');
    expect(text(2, 'de')).toContain('Sie haben Ihre Reservierung');
    expect(text(2, 'de')).toContain('wartet weiterhin auf Genehmigung');
    expect(text(3)).toContain('Requested time: Tue, 2 Jun 2026');
    expect(text(4)).toContain('Reason: Too long');
    expect(text(5)).toContain('Your booking stays as it was: Mon, 1 Jun 2026');
    expect(text(6)).toContain('fewer parallel bookings');
  });

  it('lists every affected booking of the holder in the maintenance mail, in the plugin timezone', () => {
    const many = notices[notices.length - 1];
    const en = renderEmail(many.email, 'en');
    expect(en.text).toContain('These bookings of yours overlap');
    expect(en.text).toContain('Mon, 1 Jun 2026, 14:00 CEST – 15:00; Tue, 2 Jun 2026, 10:00 CEST – 11:00');
    expect(en.hrefs).toEqual(['https://app.test/reservations']);
    const window = { startTime: r.startTime, endTime: r2.endTime, reason: null };
    const de = renderEmail(ops.maintenanceAffected({ ...m, lang: 'de' }, [r, r2], window).email, 'de');
    expect(de.text).toContain('Diese Reservierungen von Ihnen');
    expect(de.text).toContain('Mo., 1. Juni 2026, 14:00 MESZ – 15:00; Di., 2. Juni 2026, 10:00 MESZ – 11:00');
    const one = renderEmail(notices[11].email, 'en');
    expect(one.text).toContain('Your booking (Mon, 1 Jun 2026, 14:00 CEST – 15:00) overlaps');
    expect(one.hrefs).toEqual(['https://app.test/reservations/7']);
  });

  it('gives mails to users other than the holder only the resource and the times (no note, reasons, holder or id)', () => {
    for (const notice of [ops.handover(m, r), ops.overrunForUser(m, r)]) {
      expect(notice.email.variables).toEqual({
        resource: { name: 'Laser' },
        reservation: {
          when: 'Mon, 1 Jun 2026, 14:00 CEST – 15:00',
          startTime: '14:00',
          endTime: '15:00',
        },
      });
      expect(JSON.stringify(notice)).not.toMatch(/Rush|Fine|Broken|Ada/);
    }
  });

  it('does not promise "tomorrow" in the 24h reminder subject (it can go out later after downtime)', () => {
    const reminder = ops.reminder24h(m, r, settings).email;
    expect(renderEmail(reminder, 'en').subject).toBe('Reminder: Laser from 14:00');
    expect(renderEmail(reminder, 'de').subject).toBe('Erinnerung: Laser ab 14:00');
  });
});

describe('formal German texts (ATT-1524)', () => {
  const INFORMAL = /\b([Dd]u|[Dd]ein\w*|[Dd]ich|[Dd]ir)\b|\b(Klicke|Bestätige|Öffne|Wähle)\b/;

  it('addresses the recipient formally in every shipped German text', () => {
    for (const template of EMAIL_TEMPLATES) {
      for (const [key, text] of Object.entries(template.translations.de)) {
        expect({ template: template.id, key, informal: INFORMAL.test(text) }).toEqual({
          template: template.id,
          key,
          informal: false,
        });
      }
    }
  });

  it('lists the informal texts of earlier releases so an installed translation moves on', () => {
    const withPrevious = EMAIL_TEMPLATES.filter((template) => template.previousTranslations?.de);
    expect(withPrevious.length).toBeGreaterThan(15);
    for (const template of withPrevious) {
      for (const [key, earlier] of Object.entries(template.previousTranslations?.de ?? {})) {
        expect(template.translations.de[key]).toBeDefined();
        expect(earlier.length).toBeGreaterThan(0);
        for (const text of earlier) expect(text).not.toBe(template.translations.de[key]);
      }
    }
    const stillNeeded = EMAIL_TEMPLATES.find((template) => template.id === 'still-needed');
    // The informal subject of before ATT-1524 and the formal one of before ATT-1694.
    expect(stillNeeded?.previousTranslations?.de.subject).toHaveLength(2);
    // A mistyped template id would never apply.
    const ids = EMAIL_TEMPLATES.map((template) => template.id);
    for (const id of Object.keys(PREVIOUS_GERMAN_TEXTS)) expect(ids).toContain(id);
  });
});
