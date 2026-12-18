import { ReceiptItem } from './email-receipt.types';
import { EmailTemplateType } from '@attraccess/application-models';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EMAIL_TEMPLATE_DEFAULTS,
  readDefaultTemplateBody,
  SHIPPED_TRANSLATIONS,
} from './../email-template/email-defaults';
import { inheritTestScope } from './../test-utils/inherit-test-scope';
import { makeUser, setup } from './email.service.test-fixture';
import { segmentRangeFormatter } from './usage-receipt-allocation';

// The instance's time zone is a process setting; the specs choose it here.
let mockZone = 'Europe/Berlin';
jest.mock('../common/server-time-zone', () => ({ serverTimeZone: () => mockZone }));

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

describe('EmailService shipped usage receipt', () => {
  // Receipt times are in the zone of the server, which these specs set to Europe/Berlin.
  // Segment lines use the date and time locale of the whole email: en-GB or de-DE for the email language.
  const range = (locale: string) =>
    segmentRangeFormatter(locale === 'de' ? 'de-DE' : 'en-GB', 'Europe/Berlin')(
      '2026-09-20T10:00:00.000Z',
      '2026-09-20T10:30:00.000Z',
    );

  const scope = {
    get setup() {
      return setup;
    },
    get makeUser() {
      return makeUser;
    },
  };

  describe('shipped usage receipt', () => {
    const receiptType = EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY;

    const setupReceipt = (locale: 'en' | 'de') => {
      const harness = scope.setup();
      harness.emailTemplateService.findOne.mockResolvedValue({
        type: receiptType,
        subject: EMAIL_TEMPLATE_DEFAULTS[receiptType].subject,
        body: readDefaultTemplateBody(receiptType),
      });
      harness.emailTemplateService.getTranslationsMap.mockResolvedValue(
        Object.fromEntries(
          SHIPPED_TRANSLATIONS.filter((row) => row.templateType === receiptType && row.locale === locale).map((row) => [
            row.key,
            row.value,
          ]),
        ),
      );
      const user = scope.makeUser({ creditBalance: 1234, locale, billingFactor: 20 });
      const usage = Object.assign(
        {},
        {
          startTime: new Date('2026-09-20T10:00:00Z'),
          endTime: new Date('2026-09-20T10:01:01.001Z'),
          usageInMinutes: 999,
          billingFactor: 80,
          resource: Object.assign({}, { id: 3, name: 'Laser <script>unsafe</script>' }),
        },
      );
      const item = (values: Partial<ReceiptItem>) => Object.assign({}, values);
      const transaction = Object.assign(
        {},
        {
          amount: -94,
          items: [
            item({ name: 'PER_SESSION', quantity: 1, unitPrice: 100 }),
            item({ name: 'PER_MINUTE', quantity: 2, unitPrice: 5, durationMs: 61001 }),
            item({ name: 'PER_ATTRIBUTABLE_OPERATING_MINUTE', quantity: 1, unitPrice: 7, durationMs: 60000 }),
            item({ name: 'BILLING_FACTOR', quantity: 1, unitPrice: -23, description: '80%' }),
            item({
              name: 'Custom <strong>item</strong>',
              description: '<script>item description</script>',
              quantity: 1,
              unitPrice: 0,
            }),
          ],
        },
      );
      return { ...harness, user, usage, transaction };
    };
    const shippedUsageReceiptScope = inheritTestScope(
      {
        get setupReceipt() {
          return setupReceipt;
        },
        get receiptType() {
          return receiptType;
        },
      },
      scope,
    );

    it.each([
      {
        locale: 'en',
        labels: [
          'Session time',
          'Attributable operating time',
          'Fixed session fee',
          'Billing factor adjustment',
          'Measured: 61.001 s',
          'Measured: 60 s',
          'Billed: 2 min',
          'Billed: 1 min',
          '0.05 credits/min',
          '0.07 credits/min',
          'Applied billing factor: 80%',
        ],
      },
      {
        locale: 'de',
        labels: [
          'Sitzungszeit',
          'Zugeordnete Betriebszeit',
          'Feste Sitzungsgebühr',
          'Anpassung durch Abrechnungsfaktor',
          'Gemessen: 61,001 s',
          'Gemessen: 60 s',
          'Abgerechnet: 2 min',
          'Abgerechnet: 1 min',
          '0.05 Credits/min',
          '0.07 Credits/min',
          'Angewendeter Abrechnungsfaktor: 80%',
        ],
      },
    ] as const)('renders immutable calculations and escaped custom content in $locale', async ({ locale, labels }) => {
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt(locale);

      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

      const { html } = sendMail.mock.calls[0][0];
      for (const label of labels) expect(html).toContain(label);
      expect(html).toContain('>0.1</td>'); // 2 rounded session minutes at 0.05 credits/min.
      expect(html).toContain('0.07'); // 1 rounded operating minute at 0.07 credits/min.
      expect(html).toContain('-0.23');
      expect(html).toContain('0.94');
      expect(html).toContain('12.34');
      expect(html).toContain('Custom &lt;strong&gt;item&lt;/strong&gt;');
      expect(html).toContain('&lt;script&gt;item description&lt;/script&gt;');
      expect(html).toContain('Laser &lt;script&gt;unsafe&lt;/script&gt;');
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('PER_MINUTE');
      expect(html).not.toContain('PER_ATTRIBUTABLE_OPERATING_MINUTE');
      expect(html).not.toContain('999');
      expect(html).not.toContain('20%'); // Current user factor cannot alter a historical receipt.
    });

    describe('start and end time', () => {
      beforeEach(() => {
        mockZone = 'Europe/Berlin';
      });

      it.each([
        {
          locale: 'en',
          dateTimeLocale: undefined,
          start: 'Start: 20 Sept 2026, 12:00 CEST',
          end: 'End: 20 Sept 2026, 12:01 CEST',
        },
        {
          locale: 'de',
          dateTimeLocale: undefined,
          start: 'Start: 20.09.2026, 12:00 MESZ',
          end: 'Ende: 20.09.2026, 12:01 MESZ',
        },
        {
          locale: 'en',
          dateTimeLocale: 'de-DE',
          start: 'Start: 20.09.2026, 12:00 MESZ',
          end: 'End: 20.09.2026, 12:01 MESZ',
        },
        {
          locale: 'de',
          dateTimeLocale: 'not a locale',
          start: 'Start: 20.09.2026, 12:00 MESZ',
          end: 'Ende: 20.09.2026, 12:01 MESZ',
        },
      ] as const)(
        'reads $start and $end for $locale and the formatting locale $dateTimeLocale, not as ISO times',
        async ({ locale, dateTimeLocale, start, end }) => {
          const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt(locale);
          Object.assign(user, { dateTimeLocale });

          await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

          const { html } = sendMail.mock.calls[0][0];
          expect(html).toContain(start);
          expect(html).toContain(end);
          expect(html).not.toMatch(/2026-09-20T/);
        },
      );

      it('formats the time for a template an administrator edited, without a template migration', async () => {
        const { service, sendMail, emailTemplateService, user, usage, transaction } =
          shippedUsageReceiptScope.setupReceipt('en');
        emailTemplateService.findOne.mockResolvedValue({
          type: shippedUsageReceiptScope.receiptType,
          subject: 'Receipt',
          body: '<mj-section><mj-column><mj-text>From {{usage.startTime}} to {{usage.endTime}}</mj-text></mj-column></mj-section>',
        });

        await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

        expect(sendMail.mock.calls[0][0].html).toContain('From 20 Sept 2026, 12:00 CEST to 20 Sept 2026, 12:01 CEST');
      });

      it('leaves the end empty while the session has none, and writes the segment lines in the formatting locale', async () => {
        const { service, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt('en');
        Object.assign(user, { dateTimeLocale: 'de-DE' });
        Object.assign(usage, { endTime: null });
        transaction.items = sharedItems();
        const render = jest.spyOn(service as never, 'sendEmail').mockResolvedValue(undefined as never);

        await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

        const context = render.mock.calls[0][2] as {
          usage: { endTime: unknown };
          items: { segments: { startedAt: string; endedAt: string }[] }[];
        };
        expect(context.usage.endTime).toBeNull();
        expect(context.items[1].segments[0]).toMatchObject({
          startedAt: segmentRangeFormatter('de-DE', 'Europe/Berlin')(
            '2026-09-20T10:00:00.000Z',
            '2026-09-20T10:30:00.000Z',
          ).start,
        });
        expect(context.items[1].segments[0].startedAt).toBe('20.09.26, 12:00');
        expect(context.items[1].segments[0].endedAt).toBe('12:30 MESZ');
      });
    });

    const sharedItems = () => {
      const item = (values: Partial<ReceiptItem>) => Object.assign({}, values);
      const segment = (startedAt: string, endedAt: string, participants: number) => ({
        startedAt,
        endedAt,
        participants,
      });
      return [
        item({ name: 'PER_SESSION', quantity: 1, unitPrice: 100 }),
        item({
          name: 'Energy',
          quantity: 1,
          unitPrice: 12,
          meterQuantity: '0.8',
          meterCreditsPerUnit: 15,
          allocation: {
            kind: 'meter',
            segments: [
              {
                ...segment('2026-09-20T10:00:00.000Z', '2026-09-20T10:30:00.000Z', 2),
                totalQuantity: '1.2',
                totalCredits: 18,
                shareQuantity: '0.6',
                shareCredits: 9,
              },
              {
                ...segment('2026-09-20T10:30:00.000Z', '2026-09-20T11:00:00.000Z', 3),
                totalQuantity: '1.2',
                totalCredits: 18,
                shareQuantity: '0.4',
                shareCredits: 3,
              },
            ],
          },
        }),
        item({
          name: 'PER_ATTRIBUTABLE_OPERATING_MINUTE',
          quantity: 1,
          unitPrice: 7,
          durationMs: 90000,
          allocation: {
            kind: 'operating-time',
            segments: [
              {
                ...segment('2026-09-20T10:00:00.000Z', '2026-09-20T10:30:00.000Z', 2),
                totalQuantity: '120000',
                totalCredits: 8,
                shareQuantity: '60000',
                shareCredits: 4,
              },
              {
                ...segment('2026-09-20T10:30:00.000Z', '2026-09-20T11:00:00.000Z', 4),
                totalQuantity: '120000',
                totalCredits: 6,
                shareQuantity: '30000',
                shareCredits: 3,
              },
            ],
          },
        }),
      ];
    };

    it('adds shared fields and segments to the template context', async () => {
      const { service, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt('en');
      transaction.items = sharedItems();
      transaction.amount = -119;
      const render = jest.spyOn(service as never, 'sendEmail').mockResolvedValue(undefined as never);

      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

      const items = (render.mock.calls[0][2] as { items: Record<string, unknown>[] }).items;
      expect(items[0]).toMatchObject({ isShared: false, isSharedMeter: false, segments: [] });
      expect(items[0].shareQuantity).toBeUndefined();
      expect(items[1]).toMatchObject({
        isShared: true,
        isSharedMeter: true,
        isSharedOperatingTime: false,
        quantity: '0.8',
        shareQuantity: '0.8',
        totalQuantity: '2.4',
        total: '0.12',
        segments: [
          {
            startedAt: range('en').start,
            endedAt: range('en').end,
            participants: 2,
            totalQuantity: '1.2',
            totalCredits: '0.18',
            shareQuantity: '0.6',
            shareCredits: '0.09',
          },
          expect.objectContaining({ participants: 3, shareCredits: '0.03' }),
        ],
      });
      expect(items[2]).toMatchObject({
        isShared: true,
        isSharedOperatingTime: true,
        isDuration: false,
        shareQuantity: '90',
        totalQuantity: '240',
      });
      expect((items[2].segments as Record<string, unknown>[])[0]).toMatchObject({
        totalQuantity: '120',
        shareQuantity: '60',
      });
    });

    it.each([
      {
        locale: 'en',
        texts: [
          'Shared',
          '0.8 — your share of 2.4',
          '90 s — your share of 240 s',
          'People: 2, total 1.2 (0.18 credits), your share 0.6 (0.09 credits)',
          '20/09/2026, 12:00 – 12:30 CEST: People: 2',
          'People: 4, total 120 s (0.06 credits), your share 30 s (0.03 credits)',
        ],
      },
      {
        locale: 'de',
        texts: [
          'Geteilt',
          '0.8 — dein Anteil an 2.4',
          '90 s — dein Anteil an 240 s',
          'Personen: 2, gesamt 1.2 (0.18 Credits), dein Anteil 0.6 (0.09 Credits)',
          '20.09.26, 12:00 – 12:30 MESZ: Personen: 2',
          'Personen: 4, gesamt 120 s (0.06 Credits), dein Anteil 30 s (0.03 Credits)',
        ],
      },
    ] as const)('renders the shared breakdown in $locale', async ({ locale, texts }) => {
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt(locale);
      transaction.items = sharedItems();

      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

      const { html } = sendMail.mock.calls[0][0];
      for (const text of texts) expect(html).toMatch(text);
      // Segment times are localized; only segments start or end at 10:30.
      expect(html).not.toContain('2026-09-20T10:30:00.000Z');
      expect(html).not.toContain('PER_ATTRIBUTABLE_OPERATING_MINUTE');
    });

    it.each([
      ['de', '20.09.26, 23:00', '21.09.26, 01:00 UTC'],
      ['en', /^9\/20\/26, 11:00\sPM$/, /^09\/21\/26, 01:00\sAM UTC$/],
    ] as const)('prints the end date of a segment only when it ends on another day in %s', (locale, start, end) => {
      const overnight = segmentRangeFormatter(locale, 'UTC')('2026-09-20T23:00:00.000Z', '2026-09-21T01:00:00.000Z');
      expect(overnight.start).toMatch(start);
      expect(overnight.end).toMatch(end);
      expect(
        segmentRangeFormatter(locale, 'Europe/Berlin')('2026-09-20T10:00:00Z', '2026-09-20T10:30:00Z').end,
      ).toMatch(/^12:30(\sPM)? (MESZ|GMT\+2)$/);
      expect(segmentRangeFormatter(locale)('not a date', 'x')).toEqual({ start: 'not a date', end: 'x' });
    });

    it.each([
      {
        locale: 'en',
        notice: 'Pending: your share is charged separately once the meter can be read again.',
        quantity: '>Pending</td>',
        absent: ['Final reading unavailable', 'Shared', '>Unavailable</td>'],
      },
      {
        locale: 'de',
        notice: 'Ausstehend: Dein Anteil wird separat abgerechnet, sobald der Zähler wieder gelesen werden kann.',
        quantity: '>Ausstehend</td>',
        absent: ['Endwert nicht verfügbar', 'Geteilt', '>Nicht verfügbar</td>'],
      },
    ] as const)('explains a pending shared meter share in $locale', async ({ locale, notice, quantity, absent }) => {
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt(locale);
      transaction.amount = -100;
      transaction.items = [
        Object.assign({}, { name: 'PER_SESSION', quantity: 1, unitPrice: 100 }),
        Object.assign(
          {},
          {
            name: 'Energy',
            quantity: 1,
            unitPrice: 0,
            meterQuantity: null,
            meterCreditsPerUnit: 30,
            allocation: { kind: 'meter', segments: [], pending: true },
          },
        ),
      ];
      const render = jest.spyOn(service as never, 'sendEmail');

      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

      expect((render.mock.calls[0][2] as { items: Record<string, unknown>[] }).items[1]).toMatchObject({
        isSharePending: true,
        isShared: false,
        isUnavailable: false,
        segments: [],
      });
      const { html } = sendMail.mock.calls[0][0];
      expect(html).toContain(notice);
      expect(html).toContain(quantity);
      for (const text of absent) expect(html).not.toContain(text);
    });

    it.each(['en', 'de'] as const)('renders solo sessions exactly as the previous default in %s', async (locale) => {
      const render = async (body: string) => {
        const { service, sendMail, emailTemplateService, user, usage, transaction } =
          shippedUsageReceiptScope.setupReceipt(locale);
        emailTemplateService.findOne.mockResolvedValue({
          type: shippedUsageReceiptScope.receiptType,
          subject: EMAIL_TEMPLATE_DEFAULTS[shippedUsageReceiptScope.receiptType].subject,
          body,
        });
        await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);
        return sendMail.mock.calls[0][0].html as string;
      };
      const previous = readFileSync(
        join(__dirname, '../database/migrations/__fixtures__/refreshed-meter-receipt-totals.mjml'),
        'utf8',
      );

      const current = await render(readDefaultTemplateBody(shippedUsageReceiptScope.receiptType));
      expect(current).toBe(await render(previous.trim()));
      expect(current).not.toContain('Shared');
      expect(current).not.toContain('Geteilt');
    });

    it.each(['en_US', 'de_DE', 'invalid!', '', '   '])(
      'sends a receipt with English number formatting when the persisted locale is %j',
      async (locale) => {
        const { service, sendMail, emailTemplateService, user, usage, transaction } =
          shippedUsageReceiptScope.setupReceipt('en');
        user.locale = locale;

        await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

        expect(sendMail).toHaveBeenCalledTimes(1);
        expect(sendMail.mock.calls[0][0].html).toContain('Measured: 61.001 s');
        expect(emailTemplateService.getTranslationsMap).toHaveBeenCalledWith(
          shippedUsageReceiptScope.receiptType,
          locale === 'en_US' ? 'en-US' : locale === 'de_DE' ? 'de-DE' : 'en',
        );
      },
    );

    it.each(['en-US', 'de-DE'])('retains valid regional number formatting for %s', async (locale) => {
      const language = locale === 'de-DE' ? 'de' : 'en';
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt(language);
      user.locale = locale;

      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

      expect(sendMail.mock.calls[0][0].html).toContain(
        locale === 'de-DE' ? 'Gemessen: 61,001 s' : 'Measured: 61.001 s',
      );
    });

    it('renders migrated energy and new meter charges from generic evidence without changing settled totals', async () => {
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt('en');
      transaction.amount = -45;
      transaction.items = [
        Object.assign(
          {},
          {
            name: 'Energy (kWh)',
            quantity: 1,
            unitPrice: 45,
            meterQuantity: '1.5',
            meterCreditsPerUnit: 30,
          },
        ),
        Object.assign(
          {},
          {
            name: 'PER_MINUTE',
            quantity: 1,
            unitPrice: 0,
            meterQuantity: '9007199254740993.123456789',
            meterCreditsPerUnit: 0,
          },
        ),
      ];
      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);
      const { html } = sendMail.mock.calls[0][0];
      expect(html).toContain('Energy (kWh)');
      expect(html).toContain('1.5');
      expect(html).toContain('0.3');
      expect(html).toContain('0.45');
      expect(html).toContain('9007199254740993.123456789');
      expect(html).toContain('PER_MINUTE');
      expect(html).not.toContain('Session time');
      expect(html).not.toContain('credits/min');
    });

    it('preserves every cent of a large captured meter rate in receipts', async () => {
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt('en');
      transaction.items = [
        Object.assign(
          {},
          {
            name: 'Heartbeats',
            quantity: 1,
            unitPrice: 0,
            meterQuantity: '0',
            meterCreditsPerUnit: Number.MAX_SAFE_INTEGER,
          },
        ),
      ];
      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);
      expect(sendMail.mock.calls[0][0].html).toContain('90071992547409.91');
    });

    it('preserves every cent of nonzero settled meter totals and the receipt balance', async () => {
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt('en');
      user.creditBalance = Number.MAX_SAFE_INTEGER;
      transaction.amount = -Number.MAX_SAFE_INTEGER;
      transaction.items = [
        Object.assign(
          {},
          {
            name: 'Heartbeats',
            quantity: 1,
            unitPrice: Number.MAX_SAFE_INTEGER,
            meterQuantity: '1',
            meterCreditsPerUnit: Number.MAX_SAFE_INTEGER,
          },
        ),
      ];
      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);
      const { html } = sendMail.mock.calls[0][0];
      expect(html).toContain('>90071992547409.91</td>');
      expect(html.match(/90071992547409\.91/g)?.length).toBeGreaterThanOrEqual(4);
      expect(html).not.toContain('90071992547409.9<');
    });

    it('renders historical rounded quantities without inventing raw durations or a factor snapshot', async () => {
      const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt('en');
      usage.billingFactor = null;
      for (const item of transaction.items) item.durationMs = null;

      await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

      const { html } = sendMail.mock.calls[0][0];
      expect(html).toContain('Billed: 2 min');
      expect(html).toContain('Billed: 1 min');
      expect(html).toContain('80%'); // The immutable adjustment description remains available.
      expect(html).not.toContain('Measured:');
      expect(html).not.toContain('Applied billing factor:');
      expect(html).not.toContain('999');
    });

    it.each([0, 100])(
      'renders a frozen %i%% factor and zero raw duration without a truthiness fallback',
      async (factor) => {
        const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt('en');
        usage.billingFactor = factor;
        transaction.items = transaction.items.filter((item) => item.name !== 'BILLING_FACTOR');
        const operatingItem = transaction.items.find((item) => item.name === 'PER_ATTRIBUTABLE_OPERATING_MINUTE');
        operatingItem.durationMs = 0;
        operatingItem.quantity = 0;

        await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2);

        const { html } = sendMail.mock.calls[0][0];
        expect(html).toContain(`Applied billing factor: ${factor}%`);
        expect(html).toContain('Measured: 0 s');
        expect(html).toContain('Billed: 0 min');
      },
    );

    describe('around a project switch', () => {
      const render = async (locale: 'en' | 'de', part: { continues: boolean; project?: string }) => {
        const { service, sendMail, user, usage, transaction } = shippedUsageReceiptScope.setupReceipt(locale);
        Object.assign(usage, { project: part.project === undefined ? null : { name: part.project } });
        await service.sendResourceUsageBillingSummaryEmail(user, transaction, usage, 2, part.continues);
        return sendMail.mock.calls[0][0].html as string;
      };

      it.each([
        {
          locale: 'en' as const,
          withProject: 'was charged to the project <strong>Lamp &lt;b&gt;</strong>. Your session continues.',
          withoutProject: 'was charged without a project. Your session continues.',
          charged: 'Charged until:',
          ended: 'has ended',
          endLabel: 'End:',
        },
        {
          locale: 'de' as const,
          withProject: 'wurde dem Projekt <strong>Lamp &lt;b&gt;</strong> berechnet. Ihre Sitzung läuft weiter.',
          withoutProject: 'wurde ohne Projekt berechnet. Ihre Sitzung läuft weiter.',
          charged: 'Abgerechnet bis:',
          ended: 'ist beendet',
          endLabel: 'Ende:',
        },
      ])('says the session continues and names the project in $locale', async (texts) => {
        const html = await render(texts.locale, { continues: true, project: 'Lamp <b>' });

        expect(html).toContain(texts.withProject);
        expect(html).toContain(texts.charged);
        expect(html).not.toContain(texts.ended);
        expect(html).not.toContain(texts.endLabel);
        expect(html).not.toContain('<strong></strong>');
      });

      it.each([
        { locale: 'en' as const, text: 'was charged without a project. Your session continues.' },
        { locale: 'de' as const, text: 'wurde ohne Projekt berechnet. Ihre Sitzung läuft weiter.' },
      ])('says so for a part without a project in $locale', async ({ locale, text }) => {
        const html = await render(locale, { continues: true });

        expect(html).toContain(text);
        expect(html).not.toContain('<strong></strong>');
      });

      it('treats a project without a name as no project, never as an empty name', async () => {
        const html = await render('en', { continues: true, project: '' });

        expect(html).toContain('was charged without a project. Your session continues.');
        expect(html).not.toContain('<strong></strong>');
      });

      it.each([
        { locale: 'en' as const, ended: 'has ended', endLabel: 'End:', charged: 'Charged until:' },
        { locale: 'de' as const, ended: 'ist beendet', endLabel: 'Ende:', charged: 'Abgerechnet bis:' },
      ])('keeps the session end wording for the last part in $locale', async ({ locale, ended, endLabel, charged }) => {
        const html = await render(locale, { continues: false, project: 'Lamp' });

        expect(html).toContain(ended);
        expect(html).toContain(endLabel);
        expect(html).not.toContain(charged);
        expect(html).not.toContain('Lamp');
      });

      it.each([
        { locale: 'en' as const, charged: 'Charged until: 20 Sept 2026, 12:01 CEST' },
        { locale: 'de' as const, charged: 'Abgerechnet bis: 20.09.2026, 12:01 MESZ' },
      ])('writes the charged-until time formatted in the server zone in $locale', async ({ locale, charged }) => {
        const html = await render(locale, { continues: true, project: 'Lamp' });

        expect(html).toContain(charged);
        expect(html).not.toMatch(/2026-09-20T/);
      });
    });
  });
});
