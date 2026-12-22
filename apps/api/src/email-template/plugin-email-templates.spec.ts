import type { PluginEmailTemplate } from '@attraccess/plugins-backend-sdk';
import {
  getPluginEmailTemplate,
  listPluginEmailTemplates,
  pluginEmailTemplatesVersion,
  registerPluginEmailTemplates,
  unregisterPluginEmailTemplates,
} from './plugin-email-templates';

const template = (patch: Partial<PluginEmailTemplate> = {}): PluginEmailTemplate => ({
  id: 'confirmed',
  label: { en: 'Confirmed', de: 'Bestätigt' },
  variables: ['reservation.when'],
  subject: '{{t "subject" "Confirmed: {resource}" resource=resource.name}}',
  body: '<mj-section><mj-column><mj-text>{{t "body" "Booked {when}" when=reservation.when}}</mj-text></mj-column></mj-section>',
  translations: { de: { subject: 'Bestätigt: {resource}', body: 'Gebucht {when}' } },
  ...patch,
});

describe('plugin email template registry', () => {
  afterEach(() => unregisterPluginEmailTemplates('demo'));

  it('namespaces the key as plugin.<plugin>.<id> and lists the template', () => {
    registerPluginEmailTemplates('demo', [template()]);
    expect(getPluginEmailTemplate('plugin.demo.confirmed')).toMatchObject({
      pluginName: 'demo',
      id: 'confirmed',
      label: { en: 'Confirmed', de: 'Bestätigt' },
    });
    expect(listPluginEmailTemplates().map((entry) => entry.key)).toContain('plugin.demo.confirmed');
  });

  it('keeps the earlier shipped bodies of a declaration, and none when it lists none', () => {
    registerPluginEmailTemplates('demo', [
      template({ previousBodies: ['<mj-text>old</mj-text>'] }),
      template({ id: 'b' }),
    ]);
    expect(getPluginEmailTemplate('plugin.demo.confirmed')?.previousBodies).toEqual(['<mj-text>old</mj-text>']);
    expect(getPluginEmailTemplate('plugin.demo.b')?.previousBodies).toEqual([]);
  });

  it('keeps the earlier shipped subjects of a declaration, and none when it lists none', () => {
    registerPluginEmailTemplates('demo', [
      template({ previousSubjects: ['{{t "subject" "Old"}}'] }),
      template({ id: 'b' }),
    ]);
    expect(getPluginEmailTemplate('plugin.demo.confirmed')?.previousSubjects).toEqual(['{{t "subject" "Old"}}']);
    expect(getPluginEmailTemplate('plugin.demo.b')?.previousSubjects).toEqual([]);
  });

  it('keeps the earlier shipped translations of a declaration, and none when it lists none', () => {
    registerPluginEmailTemplates('demo', [
      template({ previousTranslations: { de: { subject: ['Alt'] } } }),
      template({ id: 'b' }),
    ]);
    expect(getPluginEmailTemplate('plugin.demo.confirmed')?.previousTranslations).toEqual({ de: { subject: ['Alt'] } });
    expect(getPluginEmailTemplate('plugin.demo.b')?.previousTranslations).toEqual({});
  });

  it('replaces an earlier registration of the same plugin and bumps the version', () => {
    registerPluginEmailTemplates('demo', [template()]);
    const before = pluginEmailTemplatesVersion();
    registerPluginEmailTemplates('demo', [template({ id: 'other' })]);
    expect(getPluginEmailTemplate('plugin.demo.confirmed')).toBeUndefined();
    expect(getPluginEmailTemplate('plugin.demo.other')).toBeDefined();
    expect(pluginEmailTemplatesVersion()).toBeGreaterThan(before);
  });

  it.each([
    ['an invalid id', { id: 'Not Valid' }, /invalid email template id/],
    ['a missing German label', { label: { en: 'x' } as never }, /label\.en and label\.de/],
    ['a variables list that is not strings', { variables: [1] as never }, /variables/],
    ['an empty subject', { subject: ' ' }, /subject/],
    ['a subject longer than the column', { subject: 'x'.repeat(256) }, /subject/],
    ['an empty body', { body: '' }, /body/],
    ['a full mjml document as body', { body: '<mjml><mj-body></mj-body></mjml>' }, /MJML fragment/],
    ['no German translations', { translations: {} as never }, /translations\.de/],
    [
      'a translation key without German text',
      { translations: { de: { subject: 'x' } } },
      /no German translation for: body/,
    ],
    ['a Handlebars syntax error in the subject', { subject: '{{#if x}}open' }, /The subject is not a valid template/],
    ['an unknown helper in the body', { body: '<mj-text>{{shout x}}</mj-text>' }, /The body is not a valid template/],
    ['a partial in the body', { body: '<mj-text>{{> footer}}</mj-text>' }, /partials and decorators/],
    ['previousBodies that is not a list', { previousBodies: 'old' as never }, /previousBodies/],
    ['previousBodies with a non-string entry', { previousBodies: [1] as never }, /previousBodies/],
    ['previousSubjects that is not a list', { previousSubjects: 'old' as never }, /previousSubjects/],
    ['previousSubjects with a non-string entry', { previousSubjects: [1] as never }, /previousSubjects/],
    ['previousTranslations that is not a map', { previousTranslations: 'old' as never }, /previousTranslations/],
    [
      'previousTranslations with a non-list entry',
      { previousTranslations: { de: { a: 'x' } } as never },
      /previousTranslations/,
    ],
  ])('rejects %s', (_name, patch, message) => {
    expect(() => registerPluginEmailTemplates('demo', [template(patch as Partial<PluginEmailTemplate>)])).toThrow(
      message,
    );
    expect(listPluginEmailTemplates().filter((entry) => entry.pluginName === 'demo')).toEqual([]);
  });

  it('rejects the same id twice and keeps the earlier registration', () => {
    registerPluginEmailTemplates('demo', [template()]);
    expect(() => registerPluginEmailTemplates('demo', [template(), template()])).toThrow(/twice/);
    expect(getPluginEmailTemplate('plugin.demo.confirmed')).toBeDefined();
  });
});
