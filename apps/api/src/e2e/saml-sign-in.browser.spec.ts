import { INestApplication, Logger } from '@nestjs/common';
import { createServer, IncomingMessage, request as httpRequest, Server, ServerResponse } from 'node:http';
import { createServer as createHttpsServer, Server as HttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { Browser, BrowserContext, Page, chromium } from 'playwright';
import { DataSource } from 'typeorm';
import { SSOProvider, SSOProviderSAMLConfiguration, Session, User } from '@attraccess/database-entities';
import { SSOProviderType } from '@attraccess/application-models';
import { bootstrap } from '../main.bootstrap';
import { AUTH_COOKIE_NAME } from '../common/services/cookie-config.service';
import { LicenseService } from '../license/license.service';
import { SettingsService } from '../settings/settings.service';
import { disposeStorage, provisionDatabase } from '../test/desktop-real-api.test-fixture';
import { createSamlTestIdp } from '../test/saml-test-idp.test-fixture';
import { selfSignedCertificate } from '../test/self-signed-certificate.test-fixture';
import { SamlLoginCookie } from '../users-and-auth/auth/sso/saml/saml-login-cookie';

/**
 * SAML sign-in against a real API in headless Chromium. The API is served over HTTPS (an in-test TLS proxy), as the
 * `__Host-` sign-in cookie requires; the identity provider is another site that signs real responses; and a sibling
 * website on the application's registrable domain plays the attacker.
 */
const APP_HOST = 'app.attraccess.test';
const SIBLING_HOST = 'help.attraccess.test';
const IDP_HOST = 'idp.saml-idp.test';
const LANDING = '/api/auth/session/logout-capability';
const SP_ISSUER = 'https://app.attraccess.test/sp';

type Fields = { SAMLResponse: string; RelayState: string };

describe('SAML sign-in from a real browser', () => {
  let app: INestApplication;
  let db: DataSource;
  let browser: Browser;
  let proxy: HttpsServer;
  let pages: Server;
  let idpServer: Server;
  let appUrl: string;
  let siblingUrl: string;
  let providerId: number;
  let idp: Awaited<ReturnType<typeof createSamlTestIdp>>;
  /** Who the identity provider signs in next, and whether it posts the answer back or only hands it out. */
  let idpUser: { nameID: string; email: string };
  let idpPostsBack = true;
  /** Every answer the identity provider produced, newest last. */
  let issued: Fields[] = [];
  let answers: Array<{ method: string; url: string; status: number }> = [];

  const listen = async (server: Server | HttpsServer) => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
  };
  const callbackPath = () => `/api/auth/sso/${SSOProviderType.SAML}/${providerId}/callback`;

  beforeAll(async () => {
    idp = await createSamlTestIdp();

    // The application's HTTPS address: TLS ends here and the request goes on to the API unchanged.
    const tls = await selfSignedCertificate(APP_HOST, [APP_HOST]);
    let apiPort = 0;
    proxy = createHttpsServer({ cert: tls.cert, key: tls.key }, (req, res) => {
      const upstream = httpRequest(
        // No keep-alive pool: every upstream connection ends with its request, so nothing holds the API open.
        { host: '127.0.0.1', port: apiPort, method: req.method, path: req.url, headers: req.headers, agent: false },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
        },
      );
      upstream.on('error', () => res.writeHead(502).end());
      req.pipe(upstream);
    });
    appUrl = `https://${APP_HOST}:${await listen(proxy)}`;

    pages = createServer((_req, res) =>
      res.setHeader('content-type', 'text/html').end('<!doctype html><title>x</title>'),
    );
    siblingUrl = `http://${SIBLING_HOST}:${await listen(pages)}`;

    // The identity provider: it reads the AuthnRequest and answers it for `idpUser` with a signed response.
    idpServer = createServer((req, res) => {
      const { id, relayState } = idp.readAuthnRequest(`http://${IDP_HOST}${req.url}`);
      const fields: Fields = {
        SAMLResponse: idp.respond({
          audience: SP_ISSUER,
          recipient: `${appUrl}${callbackPath()}`,
          ...idpUser,
          inResponseTo: id,
          sign: 'Response',
        }),
        RelayState: relayState ?? '',
      };
      issued.push(fields);
      const inputs = Object.entries(fields)
        .map(([name, value]) => `<input type="hidden" name="${name}" value="${value}">`)
        .join('');
      res.setHeader('content-type', 'text/html');
      res.end(
        idpPostsBack
          ? `<!doctype html><form method="POST" action="${appUrl}${callbackPath()}">${inputs}</form><script>document.forms[0].submit()</script>`
          : '<!doctype html><title>signed in at the identity provider</title>',
      );
    });
    const idpUrl = `http://${IDP_HOST}:${await listen(idpServer)}`;

    await provisionDatabase();
    app = (await bootstrap()).app;
    db = app.get(DataSource);
    await app.listen(0, '127.0.0.1');
    apiPort = (app.getHttpServer().address() as AddressInfo).port;
    (app.getHttpServer() as Server).on('request', (req: IncomingMessage, res: ServerResponse) =>
      res.once('finish', () =>
        answers.push({
          method: req.method ?? '',
          url: (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '',
          status: res.statusCode,
        }),
      ),
    );
    jest.spyOn(app.get(LicenseService), 'verifyLicense').mockResolvedValue({} as never);
    await app.get(SettingsService).updateAppSettings({ url: appUrl });

    const provider = await db.getRepository(SSOProvider).save({ name: 'Test IdP', type: SSOProviderType.SAML });
    providerId = provider.id;
    await db.getRepository(SSOProviderSAMLConfiguration).save({
      ssoProviderId: provider.id,
      entryPoint: `${idpUrl}/sso`,
      issuer: SP_ISSUER,
      idpIssuer: idp.issuer,
      certificate: idp.cert,
      signRequest: false,
      wantAssertionsSigned: false,
      wantAuthnResponseSigned: true,
      forceAuthn: false,
      emailAttributeKeys: ['email'],
    });

    browser = await chromium.launch({
      args: [`--host-resolver-rules=MAP *.attraccess.test 127.0.0.1, MAP ${IDP_HOST} 127.0.0.1`],
    });
  }, 300_000);

  let context: BrowserContext;
  beforeEach(async () => {
    answers = [];
    issued = [];
    idpPostsBack = true;
    context = await browser.newContext({ ignoreHTTPSErrors: true });
  });
  afterEach(async () => context?.close());
  afterAll(async () => {
    // Bounded steps: a lingering connection must not hang the suite, and the log names the step.
    const step = async (name: string, run: () => Promise<unknown>) => {
      let timer: NodeJS.Timeout | undefined;
      const timedOut = new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), 15_000)));
      const result = await Promise.race([run().then(() => 'done' as const), timedOut]);
      clearTimeout(timer);
      if (result === 'timeout') process.stderr.write(`teardown step "${name}" did not finish within 15s\n`);
    };
    await step('browser', async () => browser?.close());
    for (const [name, server] of [
      ['proxy', proxy],
      ['pages', pages],
      ['idp', idpServer],
    ] as const) {
      server?.closeAllConnections();
      await step(name, () => new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined))));
    }
    (app?.getHttpServer() as Server | undefined)?.closeAllConnections();
    await step('app', async () => app?.close());
    await step('db', async () => (db?.isInitialized ? db.destroy() : undefined));
    await disposeStorage();
  }, 90_000);

  const authCookie = async (ctx = context) =>
    (await ctx.cookies(appUrl)).find((cookie) => cookie.name === AUTH_COOKIE_NAME)?.value;
  const sessionsOf = async (email: string) => {
    const user = await db.getRepository(User).findOne({ where: { email } });
    return user ? db.getRepository(Session).count({ where: { userId: user.id } }) : 0;
  };
  /** A refused answer goes back to the application with a code, and nothing the identity provider wrote. */
  const expectFailedSignIn = (
    response: { status: () => number; headers: () => Record<string, string> },
    code = 'SsoSignInFailed',
  ) => {
    expect(response.status()).toBe(302);
    const location = new URL(response.headers().location);
    expect(location.origin).toBe(appUrl);
    expect([...location.searchParams]).toEqual([['ssoError', code]]);
  };
  const callbackAnswers = () => answers.filter((a) => a.method === 'POST' && a.url === callbackPath());

  /** Starts a sign-in in a browser the way the login button does. */
  async function startSignIn(ctx: BrowserContext, user: { nameID: string; email: string }): Promise<Page> {
    idpUser = user;
    const page = await ctx.newPage();
    await page.goto(`${appUrl}/api/auth/sso/${SSOProviderType.SAML}/${providerId}/login?redirectTo=${LANDING}`);
    return page;
  }

  /** A page on another website auto-submitting the given fields to the callback, in this browser. */
  async function autoSubmitFrom(origin: string, fields: Fields) {
    const page = await context.newPage();
    await page.goto(`${origin}/`);
    const responded = page.waitForResponse((r) => r.url() === `${appUrl}${callbackPath()}`);
    await page.evaluate(
      ({ action, fields }) => {
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = action;
        for (const [name, value] of Object.entries(fields)) {
          const input = document.createElement('input');
          input.name = name;
          input.value = value;
          form.append(input);
        }
        document.body.append(form);
        form.submit();
      },
      { action: `${appUrl}${callbackPath()}`, fields },
    );
    return responded;
  }

  it('(a) completes a sign-in started in this browser and lands on its redirect with a session', async () => {
    const victim = { nameID: 'victim', email: 'victim@example.invalid' };
    const page = await startSignIn(context, victim);
    await page.waitForURL(`${appUrl}${LANDING}`);

    expect(callbackAnswers()).toEqual([expect.objectContaining({ status: 302 })]);
    expect(await authCookie()).toBeTruthy();
    expect(await sessionsOf(victim.email)).toBe(1);
    // The identity provider saw an opaque handle, never the redirect address.
    expect(issued[0].RelayState).toMatch(/^[\w-]{43}$/);
    // Single use: the sign-in cookie is gone.
    expect((await context.cookies(appUrl)).map((c) => c.name)).not.toContain(SamlLoginCookie.NAME);
  });

  it('(b) gives no session when a sibling site auto-submits a valid assertion for the attacker’s account', async () => {
    const attacker = { nameID: 'attacker', email: 'attacker@example.invalid' };
    // The attacker starts a sign-in in their own browser and keeps the identity provider's answer.
    const attackerBrowser = await browser.newContext({ ignoreHTTPSErrors: true });
    idpPostsBack = false;
    await startSignIn(attackerBrowser, attacker);
    await attackerBrowser.close();
    const [forged] = issued;

    const response = await autoSubmitFrom(siblingUrl, forged);

    expectFailedSignIn(response);
    expect(await authCookie()).toBeUndefined();
    expect(await db.getRepository(User).count({ where: { email: attacker.email } })).toBe(0);
  });

  it('(c) refuses a used assertion posted again', async () => {
    const user = { nameID: 'repeat', email: 'repeat@example.invalid' };
    const page = await startSignIn(context, user);
    await page.waitForURL(`${appUrl}${LANDING}`);
    const sessionCookie = await authCookie();
    expect(await sessionsOf(user.email)).toBe(1);

    const response = await autoSubmitFrom(siblingUrl, issued[0]);

    expectFailedSignIn(response);
    expect(await authCookie()).toBe(sessionCookie);
    expect(await sessionsOf(user.email)).toBe(1);
  });

  it('(d) gives no session when the attacker’s assertion is posted with this browser’s own pending sign-in', async () => {
    const victim = { nameID: 'pending-victim', email: 'pending-victim@example.invalid' };
    const attacker = { nameID: 'attacker-2', email: 'attacker-2@example.invalid' };
    idpPostsBack = false;
    // The victim's sign-in is pending in this browser; the attacker keeps an answer to their own request.
    await startSignIn(context, victim);
    const attackerBrowser = await browser.newContext({ ignoreHTTPSErrors: true });
    await startSignIn(attackerBrowser, attacker);
    await attackerBrowser.close();
    const [victimAnswer, attackerAnswer] = issued;

    // Worst case: the attacker even knows the victim's RelayState handle, so the cookie checks pass and node-saml
    // itself must refuse an assertion that answers another request.
    const warned = jest.spyOn(Logger.prototype, 'warn').mockClear();
    const response = await autoSubmitFrom(siblingUrl, {
      SAMLResponse: attackerAnswer.SAMLResponse,
      RelayState: victimAnswer.RelayState,
    });

    expectFailedSignIn(response);
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('Rejected SAML response'));
    expect(await authCookie()).toBeUndefined();
    expect(await db.getRepository(User).count({ where: { email: attacker.email } })).toBe(0);
  });

  it('(e) refuses a used assertion even when the browser still holds a copy of its sign-in cookie', async () => {
    const user = { nameID: 'kept-cookie', email: 'kept-cookie@example.invalid' };
    idpPostsBack = false;
    await startSignIn(context, user);
    const kept = (await context.cookies(appUrl)).find((c) => c.name === SamlLoginCookie.NAME);
    expect(kept).toBeDefined();

    const first = await autoSubmitFrom(siblingUrl, issued[0]);
    expect(first.status()).toBe(302);
    expect(await sessionsOf(user.email)).toBe(1);
    const sessionCookie = await authCookie();

    await context.addCookies([kept as NonNullable<typeof kept>]);
    const warned = jest.spyOn(Logger.prototype, 'warn').mockClear();
    const replay = await autoSubmitFrom(siblingUrl, issued[0]);

    expectFailedSignIn(replay);
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('Rejected SAML response'));
    expect(await authCookie()).toBe(sessionCookie);
    expect(await sessionsOf(user.email)).toBe(1);
  });

  it('(f) returns to the opened page and says "cancelled" when the identity provider denies the sign-in', async () => {
    idpPostsBack = false;
    await startSignIn(context, { nameID: 'denied', email: 'denied@example.invalid' });
    const status = 'urn:oasis:names:tc:SAML:2.0:status';
    const denied =
      '<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"><samlp:Status>' +
      `<samlp:StatusCode Value="${status}:Responder"><samlp:StatusCode Value="${status}:RequestDenied"/>` +
      '</samlp:StatusCode></samlp:Status></samlp:Response>';

    const response = await autoSubmitFrom(siblingUrl, {
      SAMLResponse: Buffer.from(denied).toString('base64'),
      RelayState: issued[0].RelayState,
    });

    expectFailedSignIn(response, 'SsoSignInCancelled');
    expect(response.headers().location).toContain(`${LANDING}`);
    expect(await authCookie()).toBeUndefined();
  });

  it('(g) says "not available" when the provider is deleted while the sign-in is pending', async () => {
    idpPostsBack = false;
    await startSignIn(context, { nameID: 'gone', email: 'gone@example.invalid' });
    await db.getRepository(SSOProvider).delete(providerId);

    const response = await autoSubmitFrom(siblingUrl, issued[0]);

    expectFailedSignIn(response, 'SsoSignInUnavailable');
    expect(response.headers().location).toContain(`${LANDING}`);
    expect(await authCookie()).toBeUndefined();
  });
});
