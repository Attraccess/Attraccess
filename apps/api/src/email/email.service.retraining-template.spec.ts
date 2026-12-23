import { EmailTemplateType } from '@attraccess/application-models';
import { readDefaultLayoutBody, readDefaultTemplateBody } from '../email-template/email-defaults';
import { MjmlService } from '../email-template/mjml.service';
import { EmailLayoutService } from '../email-layout/email-layout.service';
import { EmailService } from './email.service';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));
// The suite-wide MJML mock hands the input through, which hides what MJML drops. This test needs the real compiler.
jest.mock('mjml', () => jest.requireActual('../../../../node_modules/mjml/lib/index.js'));

const AGE = 'Your training has reached its maximum age';
const INACTIVITY = 'You have not used this resource for the configured period';
const DEFAULT = 'Your training must be renewed.';
const BLOCKED = 'Access to this resource is blocked';

/** The shipped template and layout, compiled the way a real e-mail is: MJML first, Handlebars afterwards. */
async function render(retraining: { isAge: boolean; isInactivity: boolean; blocksAccess: boolean }) {
  const type = EmailTemplateType.USER_RETRAINING_REQUIRED;
  const layout = new EmailLayoutService(
    { getPlainSetting: async () => readDefaultLayoutBody() } as never,
    new MjmlService(),
    {} as never,
  );
  const service = new EmailService(
    { getDefaultLanguage: async () => 'en' } as never,
    { getTranslationsMap: async () => ({}) } as never,
    layout,
    {} as never,
    {} as never,
    {} as never,
  );
  const template = { type, subject: 'Retraining', body: readDefaultTemplateBody(type) };
  const context = { user: { displayName: 'Alice' }, resource: { name: 'Lathe', url: 'https://x/1' }, retraining };
  const { body } = await service['convertTemplate'](template as never, context, 'en');
  return body;
}

describe('the shipped retraining e-mail', () => {
  it.each([
    ['age', { isAge: true, isInactivity: false }, AGE],
    ['inactivity', { isAge: false, isInactivity: true }, INACTIVITY],
    ['no particular', { isAge: false, isInactivity: false }, DEFAULT],
  ])('gives only the %s reason, and says "blocked" only when asked to', async (_name, reason, sentence) => {
    for (const blocksAccess of [true, false]) {
      const body = await render({ ...reason, blocksAccess });
      expect([AGE, INACTIVITY, DEFAULT].filter((text) => body.includes(text))).toEqual([sentence]);
      expect(body.includes(BLOCKED)).toBe(blocksAccess);
      expect(body).toContain('Open Resource');
      expect(body).not.toContain('{{');
    }
  });
});
