import { describe, expect, it } from 'vitest';
import { licenseRequestMailto } from './licenseRequestMailto';
import en from './en.json';
import de from './de.json';

type Mail = Record<string, string>;
const translate = (texts: { mail: Mail }) => (key: string) => texts.mail[key.replace('mail.', '')];

function read(href: string) {
  const [address, query] = href.split('?');
  const [subject, body] = query.split('&').map((part) => decodeURIComponent(part.slice(part.indexOf('=') + 1)));
  return { address, subject, body, query };
}

describe('licenseRequestMailto', () => {
  it('asks for a license with the Instance ID and the address, and leaves lines to fill in', () => {
    const mail = read(licenseRequestMailto(translate(en), { instanceId: 'inst-1', url: 'https://a.example/?x=1&y=ä' }));

    expect(mail.address).toBe('mailto:contact@attraccess.com');
    expect(mail.subject).toBe('License for Attraccess');
    expect(mail.body.split('\r\n')).toEqual([
      'Hello,',
      '',
      'I would like to request a license for our Attraccess installation.',
      '',
      'Instance ID: inst-1',
      'Address: https://a.example/?x=1&y=ä',
      'Purchase or 30-day evaluation: ',
      'Organization: ',
      'Number of users and machines: ',
      'Features needed: ',
    ]);
  });

  it('encodes special characters, spaces and line breaks (German)', () => {
    const { query, subject, body } = read(licenseRequestMailto(translate(de), { instanceId: 'inst-1' }));

    expect(subject).toBe('Lizenz für Attraccess');
    expect(body).toContain('Benötigte Funktionen: ');
    expect(query).toContain('f%C3%BCr%20Attraccess');
    expect(query).toContain('%0D%0A');
    expect(query).not.toMatch(/[\s+ä-ü]/);
  });

  it('leaves out what is not known', () => {
    const { body } = read(licenseRequestMailto(translate(en), { instanceId: null, url: undefined }));

    expect(body).not.toMatch(/Instance ID|Address|null|undefined/);
    expect(body).toContain('Organization: ');
  });
});
