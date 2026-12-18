import { EmailTemplateType } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { SHIPPED_TRANSLATIONS } from '../../../email-template/email-defaults';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { GermanFormalEmailTranslations1797500000000 } from './1797500000000-german-formal-email-translations';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

const INFORMAL =
  /\b(du|dein\w*|dich|dir|klicke|bestätige|kopiere|prüfe|kontaktiere|öffne|wähle|gib|scanne|stell|bring|starte|storniere|folge|melde|lade|nutze|verwende|achte|beachte|setze|versuche)\b/i;

describe('GermanFormalEmailTranslations1797500000000 (persistence)', () => {
  let source: DataSource;
  const migration = new GermanFormalEmailTranslations1797500000000();
  const run = async () => {
    const runner = source.createQueryRunner();
    try {
      await migration.up(runner);
    } finally {
      await runner.release();
    }
  };
  const stored = async (type: string, key: string): Promise<string | undefined> =>
    (
      await source.query(
        `SELECT "value" FROM "email_template_translations" WHERE "templateType" = $1 AND "key" = $2 AND "locale" = 'de'`,
        [type, key],
      )
    )[0]?.value;
  const shipped = (type: string, key: string) =>
    SHIPPED_TRANSLATIONS.find((row) => row.templateType === type && row.key === key && row.locale === 'de')
      ?.value as string;

  afterEach(() => closeTestDataSource(source));

  describe('on a database that stores the informal texts', () => {
    beforeEach(async () => {
      const index = postgresMigrations.indexOf(GermanFormalEmailTranslations1797500000000);
      source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
    });

    it('stores informal German texts before the migration', async () => {
      expect(await stored(EmailTemplateType.RESET_PASSWORD, 'subject')).toBe('Setze dein Passwort zurück');
    });

    it('replaces every untouched informal text with the shipped formal one, session and security mails included', async () => {
      await run();

      const rows: Array<{ templateType: string; key: string; value: string }> = await source.query(
        `SELECT "templateType", "key", "value" FROM "email_template_translations" WHERE "locale" = 'de'`,
      );
      expect(rows.length).toBeGreaterThan(40);
      for (const row of rows) {
        expect({ ...row, informal: INFORMAL.test(row.value) }).toEqual({ ...row, informal: false });
        expect(row.value).toBe(shipped(row.templateType, row.key));
      }
      expect(await stored(EmailTemplateType.RESET_PASSWORD, 'subject')).toBe('Setzen Sie Ihr Passwort zurück');
      expect(await stored(EmailTemplateType.PROJECT_INVITATION, 'subject')).toBe('Sie wurden zu {project} eingeladen');
    });

    it('leaves a text an administrator edited, and is idempotent', async () => {
      await source.query(
        `UPDATE "email_template_translations" SET "value" = 'Moin, dein Passwort' WHERE "templateType" = $1 AND "key" = 'subject' AND "locale" = 'de'`,
        [EmailTemplateType.RESET_PASSWORD],
      );

      await run();
      await run();

      expect(await stored(EmailTemplateType.RESET_PASSWORD, 'subject')).toBe('Moin, dein Passwort');
      expect(await stored(EmailTemplateType.VERIFY_EMAIL, 'subject')).toBe('Bestätigen Sie Ihre E-Mail-Adresse');
    });

    it('does not touch other locales', async () => {
      await source.query(
        `INSERT INTO "email_template_translations" ("templateType", "key", "locale", "value") VALUES ($1, 'subject', 'de-AT', 'Bestätige deine E-Mail-Adresse')`,
        [EmailTemplateType.VERIFY_EMAIL],
      );

      await run();

      const [row] = await source.query(
        `SELECT "value" FROM "email_template_translations" WHERE "locale" = 'de-AT' AND "templateType" = $1`,
        [EmailTemplateType.VERIFY_EMAIL],
      );
      expect(row.value).toBe('Bestätige deine E-Mail-Adresse');
    });
  });

  it('leaves a fresh installation with the formal texts of every shipped German translation', async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });

    const rows: Array<{ templateType: string; key: string; value: string }> = await source.query(
      `SELECT "templateType", "key", "value" FROM "email_template_translations" WHERE "locale" = 'de'`,
    );
    expect(rows.length).toBeGreaterThan(40);
    for (const row of rows) {
      expect(row.value).toBe(shipped(row.templateType, row.key));
    }
  });
});
