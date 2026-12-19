import * as crypto from 'crypto';
import { SignedCookieValue } from './signed-cookie-value';

describe('SignedCookieValue', () => {
  const signer = new SignedCookieValue('secret');

  it('reads back what it signed', () => {
    expect(signer.verify(signer.sign({ a: 1, b: 'x' }))).toEqual({ a: 1, b: 'x' });
  });

  it.each([
    ['a value signed with another key', () => new SignedCookieValue('other').sign({ a: 1 })],
    [
      'a changed payload',
      () => `${Buffer.from('{"a":2}').toString('base64url')}.${signer.sign({ a: 1 }).split('.')[1]}`,
    ],
    ['a value without signature', () => signer.sign({ a: 1 }).split('.')[0]],
    ['a truncated signature', () => signer.sign({ a: 1 }).slice(0, -2)],
    ['an empty value', () => ''],
  ])('refuses %s', (_name, value) => {
    expect(signer.verify(value())).toBeNull();
  });

  it('refuses a correctly signed value that is not JSON', () => {
    const data = Buffer.from('not json').toString('base64url');
    const signature = crypto.createHmac('sha256', 'secret').update(data).digest('base64url');
    expect(signer.verify(`${data}.${signature}`)).toBeNull();
  });
});
