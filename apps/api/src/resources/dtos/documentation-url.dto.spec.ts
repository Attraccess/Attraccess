import 'reflect-metadata';
import { DocumentationType } from '@attraccess/application-models';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateResourceDto } from './createResource.dto';
import { UpdateResourceDto } from './updateResource.dto';

const VALID = [
  'https://example.com/a',
  'http://192.168.1.5/m.pdf',
  'http://wiki.local:8080/a',
  'http://wiki/x',
  'http://localhost:3000',
];
const INVALID = [
  'example.com',
  '//ex.com',
  'https:example.com/a',
  'http:wiki/x',
  'ftp://x.com',
  'about:blank',
  'data:text/html,x',
  'javascript:void(0)',
  'JavaScript:void(0)',
  'http://wiki_int/x',
  ' https://example.com',
  'not a link',
];

describe.each([
  ['CreateResourceDto', CreateResourceDto],
  ['UpdateResourceDto', UpdateResourceDto],
])('%s documentationUrl', (_name, dto: new () => object) => {
  async function isAccepted(body: Record<string, unknown>) {
    const errors = await validate(plainToInstance(dto, { name: 'Laser', ...body }));
    return !errors.some(({ property }) => property === 'documentationUrl');
  }

  describe.each([
    ['without a type', {}],
    ['with type url', { documentationType: DocumentationType.URL }],
    ['with type markdown', { documentationType: DocumentationType.MARKDOWN }],
  ])('%s', (_case, type) => {
    it.each(VALID)('accepts %s', async (documentationUrl) => {
      expect(await isAccepted({ ...type, documentationUrl })).toBe(true);
    });

    it.each(INVALID)('rejects %j', async (documentationUrl) => {
      expect(await isAccepted({ ...type, documentationUrl })).toBe(false);
    });

    it('accepts an omitted or null link', async () => {
      expect(await isAccepted(type)).toBe(true);
      expect(await isAccepted({ ...type, documentationUrl: null })).toBe(true);
    });
  });

  it('accepts an empty link, except together with type url', async () => {
    expect(await isAccepted({ documentationUrl: '' })).toBe(true);
    expect(await isAccepted({ documentationType: DocumentationType.MARKDOWN, documentationUrl: '' })).toBe(true);
    expect(await isAccepted({ documentationType: DocumentationType.URL, documentationUrl: '' })).toBe(false);
  });
});
