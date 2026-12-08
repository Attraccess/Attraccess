import { approvedSsoRedirect } from './sso-redirect-target';

describe('approvedSsoRedirect', () => {
  const request = { protocol: 'https', host: 'app.example' };
  const approvedOrigins = { isApproved: jest.fn(async (origin: string) => origin === 'https://app.example') };
  const applicationUrl = jest.fn(async () => 'https://app.example/home');

  it('keeps a requested address on an approved origin', async () => {
    await expect(
      approvedSsoRedirect('https://app.example/resources?x=1', request, approvedOrigins, applicationUrl),
    ).resolves.toBe('https://app.example/resources?x=1');
  });

  it.each(['https://evil.example/x', '//evil.example/x', 'javascript:alert(1)', 'not a url'])(
    'never redirects to the unapproved or malformed address %p, but to the application URL',
    async (candidate) => {
      await expect(approvedSsoRedirect(candidate, request, approvedOrigins, applicationUrl)).resolves.toBe(
        'https://app.example/home',
      );
    },
  );

  it('stays without a redirect when none was requested', async () => {
    await expect(approvedSsoRedirect(undefined, request, approvedOrigins, applicationUrl)).resolves.toBeUndefined();
  });

  it('uses the application URL when no origin check is available, and nothing without one', async () => {
    await expect(approvedSsoRedirect('https://app.example/x', request, undefined, applicationUrl)).resolves.toBe(
      'https://app.example/home',
    );
    await expect(
      approvedSsoRedirect('https://evil.example/x', request, approvedOrigins, async () => ''),
    ).resolves.toBeUndefined();
  });
});
