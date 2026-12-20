import { EmailTemplate, EmailTemplateTranslation } from '@attraccess/database-entities';
import { EmailTemplateType } from '@attraccess/application-models';
import type { PluginEmailTemplate } from '@attraccess/plugins-backend-sdk';
import { DataSource } from 'typeorm';
import { TypeOrmEmailTemplateStore } from '../database/adapters/email/typeorm-email-template-store';
import { TransactionHandles } from '../database/adapters/common/transaction-handles';
import { EmailTemplateService } from './email-template.service';
import { MjmlService } from './mjml.service';
import { registerPluginEmailTemplates, unregisterPluginEmailTemplates } from './plugin-email-templates';
import { createTestDataSource, closeTestDataSource } from '../test-utils/test-database';

const ACTOR = { id: 1, authenticationMethod: 'session' as const };
const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };

const KEY = 'plugin.demo.confirmed' as EmailTemplateType;

const declared = (patch: Partial<PluginEmailTemplate> = {}): PluginEmailTemplate => ({
  id: 'confirmed',
  label: { en: 'Confirmed', de: 'Bestätigt' },
  variables: ['reservation.when'],
  subject: '{{t "subject" "Confirmed: {resource}" resource=resource.name}}',
  body: '<mj-section><mj-column><mj-text>{{t "body" "Booked {when}" when=reservation.when}}</mj-text></mj-column></mj-section>',
  translations: { de: { subject: 'Bestätigt: {resource}', body: 'Gebucht {when}' } },
  ...patch,
});

describe('EmailTemplateService with plugin templates (real SQLite)', () => {
  let dataSource: DataSource;
  let service: EmailTemplateService;

  const stored = () => dataSource.getRepository(EmailTemplate).findOneBy({ type: KEY });
  const translations = async () =>
    Object.fromEntries(
      (await dataSource.getRepository(EmailTemplateTranslation).findBy({ templateType: KEY })).map((row) => [
        `${row.locale}:${row.key}`,
        row.value,
      ]),
    );

  beforeEach(async () => {
    dataSource = await createTestDataSource({ synchronize: true, entities: [EmailTemplate, EmailTemplateTranslation] });
    service = new EmailTemplateService(
      new TypeOrmEmailTemplateStore(
        dataSource.getRepository(EmailTemplate),
        dataSource.getRepository(EmailTemplateTranslation),
        new TransactionHandles(undefined as never),
      ),
      new MjmlService(),
      audit as never,
    );
    registerPluginEmailTemplates('demo', [declared()]);
  });

  afterEach(async () => {
    unregisterPluginEmailTemplates('demo');
    await closeTestDataSource(dataSource);
  });

  it('seeds the declared template and its shipped translations on first use', async () => {
    await service.onApplicationBootstrap();
    expect(await stored()).toMatchObject({ subject: declared().subject, variables: ['reservation.when'] });
    expect(await translations()).toEqual({ 'de:subject': 'Bestätigt: {resource}', 'de:body': 'Gebucht {when}' });
  });

  it('is idempotent and never overwrites admin edits', async () => {
    await service.onApplicationBootstrap();
    await service.update(
      KEY,
      {
        subject: 'Admin subject',
        body: '<mj-section><mj-column><mj-text>Mine</mj-text></mj-column></mj-section>',
      },
      ACTOR,
    );
    await service.setTranslations(KEY, 'de', { subject: 'Admin Betreff' }, ACTOR);

    registerPluginEmailTemplates('demo', [
      declared({ subject: '{{t "subject" "New default"}}', translations: { de: { subject: 'Neu', body: 'Neu' } } }),
    ]);
    await service.findOne(KEY);

    expect(await stored()).toMatchObject({ subject: 'Admin subject' });
    expect((await stored())?.body).toContain('Mine');
    // the admin's German set stays as it is; new shipped defaults do not fill it up
    expect(await translations()).toEqual({ 'de:subject': 'Admin Betreff' });
  });

  it('does not bring back translations an admin deleted when it syncs again', async () => {
    await service.onApplicationBootstrap();
    await service.deleteTranslations(KEY, 'de', ACTOR);

    registerPluginEmailTemplates('demo', [declared()]); // what a reboot or plugin reload does
    await service.findAll();

    expect(await translations()).toEqual({});
    expect(await service.getTranslationsMap(KEY, 'de')).toEqual({});
  });

  it('retries a template that could not be stored instead of treating the sync as done', async () => {
    const sync = jest.spyOn(
      service as unknown as { syncPluginTemplate: (declared: unknown) => Promise<void> },
      'syncPluginTemplate',
    );
    sync.mockRejectedValueOnce(new Error('database is locked'));
    await service.onApplicationBootstrap();
    expect(await stored()).toBeNull();

    await expect(service.findOne(KEY)).resolves.toMatchObject({ subject: declared().subject });
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('runs another sync for a caller arriving after the registry changed during a running one', async () => {
    const first = service.findAll();
    registerPluginEmailTemplates('demo', [declared(), declared({ id: 'second' })]);
    await expect(service.findOne('plugin.demo.second' as EmailTemplateType)).resolves.toMatchObject({
      type: 'plugin.demo.second',
    });
    await first;
  });

  describe('previousBodies', () => {
    const OLD_BODY = declared().body;
    const NEW_BODY = OLD_BODY.replace('Booked', 'Reserved');
    const upgrade = () =>
      registerPluginEmailTemplates('demo', [declared({ body: NEW_BODY, previousBodies: [OLD_BODY] })]);

    it('moves a stored body that still equals an earlier shipped one to the declared body', async () => {
      await service.onApplicationBootstrap();

      upgrade();
      await service.findOne(KEY);

      expect((await stored())?.body).toBe(NEW_BODY);
      expect(await translations()).toEqual({ 'de:subject': 'Bestätigt: {resource}', 'de:body': 'Gebucht {when}' });
    });

    it('keeps a body an admin edited', async () => {
      await service.onApplicationBootstrap();
      const edited = '<mj-section><mj-column><mj-text>Mine</mj-text></mj-column></mj-section>';
      await service.update(KEY, { body: edited }, ACTOR);

      upgrade();
      await service.findOne(KEY);

      expect((await stored())?.body).toBe(edited);
    });
  });

  describe('previousSubjects', () => {
    const OLD_SUBJECT = declared().subject;
    const NEW_SUBJECT = '{{t "subject" "All set: {resource}" resource=resource.name}}';
    const upgrade = () =>
      registerPluginEmailTemplates('demo', [declared({ subject: NEW_SUBJECT, previousSubjects: [OLD_SUBJECT] })]);

    it('moves a stored subject that still equals an earlier shipped one to the declared subject', async () => {
      await service.onApplicationBootstrap();

      upgrade();
      await service.findOne(KEY);

      expect(await stored()).toMatchObject({ subject: NEW_SUBJECT, body: declared().body });
    });

    it('keeps a subject an admin edited', async () => {
      await service.onApplicationBootstrap();
      await service.update(KEY, { subject: 'Admin subject' }, ACTOR);

      upgrade();
      await service.findOne(KEY);

      expect(await stored()).toMatchObject({ subject: 'Admin subject' });
    });
  });

  describe('previousTranslations', () => {
    const OLD_DE = { subject: 'Bestätige dein Konto: {resource}', body: 'Du hast gebucht {when}' };
    const upgrade = () =>
      registerPluginEmailTemplates('demo', [
        declared({
          translations: { de: { subject: 'Bestätigt: {resource}', body: 'Gebucht {when}' } },
          previousTranslations: { de: { subject: [OLD_DE.subject], body: [OLD_DE.body] } },
        }),
      ]);

    it('moves a stored translation that still equals an earlier shipped one to the declared text', async () => {
      await service.onApplicationBootstrap();
      await service.setTranslations(KEY, 'de', OLD_DE, ACTOR);

      upgrade();
      await service.findOne(KEY);

      expect(await translations()).toEqual({ 'de:subject': 'Bestätigt: {resource}', 'de:body': 'Gebucht {when}' });
    });

    it('keeps a translation an admin edited and one that is not listed', async () => {
      await service.onApplicationBootstrap();
      await service.setTranslations(KEY, 'de', { subject: 'Mein Betreff', body: OLD_DE.body }, ACTOR);

      registerPluginEmailTemplates('demo', [
        declared({
          translations: { de: { subject: 'Bestätigt: {resource}', body: 'Gebucht {when}' } },
          previousTranslations: { de: { body: [OLD_DE.body] } },
        }),
      ]);
      await service.findOne(KEY);

      expect(await translations()).toEqual({ 'de:subject': 'Mein Betreff', 'de:body': 'Gebucht {when}' });
    });

    it('matches any of several earlier texts and ignores inherited names such as a key called "constructor"', async () => {
      const withConstructorKey = (de: Record<string, string>) =>
        declared({
          body: '<mj-section><mj-column><mj-text>{{t "constructor" "Built"}} {{t "body" "Booked {when}" when=reservation.when}}</mj-text></mj-column></mj-section>',
          translations: { de },
        });
      registerPluginEmailTemplates('demo', [
        withConstructorKey({ subject: 'Bestätigt: {resource}', body: 'Gebucht {when}', constructor: 'Gebaut' }),
      ]);
      await service.onApplicationBootstrap();
      await service.setTranslations(
        KEY,
        'de',
        { subject: 'Bestätigt: {resource}', body: 'Du hast gebucht {when}', constructor: 'Gebaut' },
        ACTOR,
      );

      registerPluginEmailTemplates('demo', [
        {
          ...withConstructorKey({ subject: 'Bestätigt: {resource}', body: 'Gebucht {when}', constructor: 'Gebaut' }),
          previousTranslations: { de: { body: ['Ganz alt {when}', 'Du hast gebucht {when}'] } },
        },
      ]);
      await service.findOne(KEY);

      expect(await translations()).toEqual({
        'de:subject': 'Bestätigt: {resource}',
        'de:body': 'Gebucht {when}',
        'de:constructor': 'Gebaut',
      });
    });
  });

  it('follows a changed variable list of the declaration', async () => {
    await service.onApplicationBootstrap();
    registerPluginEmailTemplates('demo', [declared({ variables: ['reservation.when', 'resource.name'] })]);
    expect((await service.findOne(KEY)).variables).toEqual(['reservation.when', 'resource.name']);
  });

  it('lists plugin templates tagged with their plugin next to core ones, and hides those of unloaded plugins', async () => {
    await dataSource.getRepository(EmailTemplate).insert({
      type: EmailTemplateType.VERIFY_EMAIL,
      subject: 'Core',
      body: '<mj-section></mj-section>',
      variables: [],
    });
    await service.onApplicationBootstrap();
    const listed = await service.findAll();
    expect(listed.find((item) => item.type === EmailTemplateType.VERIFY_EMAIL)?.plugin).toBeUndefined();
    expect(listed.find((item) => item.type === KEY)?.plugin).toEqual({
      name: 'demo',
      label: { en: 'Confirmed', de: 'Bestätigt' },
    });

    unregisterPluginEmailTemplates('demo');
    expect((await service.findAll()).map((item) => item.type)).toEqual([EmailTemplateType.VERIFY_EMAIL]);
    await expect(service.findOne(KEY)).rejects.toThrow('not found');
  });

  it('resets a plugin template to the declared default and shipped translations', async () => {
    await service.onApplicationBootstrap();
    await service.update(KEY, { subject: 'Admin subject' }, ACTOR);
    await service.setTranslations(KEY, 'de', { subject: 'Admin Betreff' }, ACTOR);
    const reset = await service.resetToDefault(KEY, ACTOR);
    expect(reset.subject).toBe(declared().subject);
    expect(await translations()).toEqual({ 'de:subject': 'Bestätigt: {resource}', 'de:body': 'Gebucht {when}' });
  });

  it('does not register a template whose MJML is invalid, and keeps the others', async () => {
    registerPluginEmailTemplates('demo', [
      declared({ id: 'broken', body: '<mj-invalid-tag>Hello</mj-invalid-tag>' }),
      declared(),
    ]);
    await service.onApplicationBootstrap();
    expect(await dataSource.getRepository(EmailTemplate).findOneBy({ type: 'plugin.demo.broken' as never })).toBeNull();
    expect(await stored()).not.toBeNull();
  });

  it('merges the shipped German text with regional locales like core templates', async () => {
    await service.onApplicationBootstrap();
    expect(await service.getTranslationsMap(KEY, 'de-AT')).toEqual({
      subject: 'Bestätigt: {resource}',
      body: 'Gebucht {when}',
    });
  });
});
