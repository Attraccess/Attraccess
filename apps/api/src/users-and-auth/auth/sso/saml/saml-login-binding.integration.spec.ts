import { inflateRawSync } from 'node:zlib';
import { SAML } from '@node-saml/node-saml';
import type { PassportSamlConfig } from '@node-saml/passport-saml';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { ForbiddenException, Logger, UnauthorizedException } from '@nestjs/common';
import { Session, User } from '@attraccess/database-entities';
import type { SsoSamlConfigurationRecord } from '@attraccess/application-models';
import { GenericContainer, StartedTestContainer } from 'testcontainers';
import Redis from 'ioredis';
import type { DataSource } from 'typeorm';
import { createSamlTestIdp } from '../../../../test/saml-test-idp.test-fixture';
import { closeTestDataSource, createTestDataSource } from '../../../../test-utils/test-database';
import { PostgresSessionStore } from '../../../../database/adapters/sessions/postgres-session-store';
import { TokenHashService } from '../../../../encryption/token-hash.service';
import { MetricsService } from '../../../../metrics/metrics.service';
import { SettingsService } from '../../../../settings/settings.service';
import { LicenseService } from '../../../../license/license.service';
import { pendingSsoIdentityCheck } from '../../identity-check/sso-identity-check-request';
import { SESSION_STORE, SessionStore } from '../../session-store/session-store';
import { ValkeySessionStore } from '../../session-store/valkey.session-store';
import { SsoAccountResolver } from '../account-resolution/sso-account-resolver.service';
import { SSOService } from '../sso.service';
import { RbacService } from '../../../rbac/rbac.service';
import { SSOSamlGuard } from './saml.guard';
import { SSOSamlStrategy } from './saml.strategy';
import { SamlLoginCookie } from './saml-login-cookie';
import { SamlResponseCheck } from './saml-response-check';
import type { SSOSamlRequest } from './saml.types';

jest.setTimeout(90_000);

const APP = 'https://app.example.test';
const PROVIDER_ID = 3;
const SP_ISSUER = `${APP}/sp`;
const CALLBACK = `${APP}/api/auth/sso/SAML/${PROVIDER_ID}/callback`;
const hash = { hashToken: (token: string) => `hashed:${token}` } as TokenHashService;

type Signed = 'Assertion' | 'Response';
type Idp = Awaited<ReturnType<typeof createSamlTestIdp>>;

/**
 * Real node-saml validation of signed responses against the sign-in binding: the guard, the login cookie, the
 * request-ID cache in the shared store and the strategy, the way passport-saml's MultiSamlStrategy chains them.
 * Two strategy instances share one store, as two API instances do.
 */
for (const backend of ['PostgreSQL', 'Valkey'] as const) {
  describe(`SAML sign-in bound to the browser that started it (${backend} store)`, () => {
    let idp: Idp;
    let store: SessionStore;
    let source: DataSource | undefined;
    let client: Redis | undefined;
    let container: StartedTestContainer | undefined;

    beforeAll(async () => {
      idp = await createSamlTestIdp();
      if (backend === 'PostgreSQL') {
        source = await createTestDataSource();
        store = new PostgresSessionStore(source.getRepository(Session), hash);
      } else {
        container = await new GenericContainer('valkey/valkey:9-alpine').withExposedPorts(6379).start();
        client = new Redis(container.getMappedPort(6379), container.getHost());
        store = new ValkeySessionStore(client, { findSessionUser: async () => null as never }, hash);
      }
    });
    afterAll(async () => {
      if (source) await closeTestDataSource(source);
      await client?.quit();
      await container?.stop();
    });

    let resolveSsoUser: jest.Mock;
    let syncSsoRoles: jest.Mock;
    let recordSignInProvisioning: jest.Mock;
    let failures: jest.Mock;
    let configuration: SsoSamlConfigurationRecord;
    let guard: SSOSamlGuard;
    const confirmation = { begin: jest.fn() };
    let instances: SSOSamlStrategy[];

    beforeEach(async () => {
      await client?.flushdb();
      await source?.query('DELETE FROM sso_logout_state');
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      resolveSsoUser = jest.fn(async () => ({ user: { id: 1, username: 'person' } as User, created: true }));
      syncSsoRoles = jest.fn();
      recordSignInProvisioning = jest.fn();
      failures = jest.fn();
      configuration = {
        ssoProviderId: PROVIDER_ID,
        entryPoint: 'https://idp.example.test/sso',
        issuer: SP_ISSUER,
        idpIssuer: idp.issuer,
        certificate: idp.cert,
        signRequest: false,
        wantAssertionsSigned: true,
        wantAuthnResponseSigned: false,
        forceAuthn: false,
        audience: null,
        emailAttributeKeys: ['email'],
      } as unknown as SsoSamlConfigurationRecord;
      const metrics = { authSsoLoginFailuresTotal: { inc: failures } } as unknown as MetricsService;
      const cookie = new SamlLoginCookie({
        get: () => ({ AUTH_SESSION_SECRET: 'saml-binding-secret' }),
      } as unknown as ConfigService);
      guard = new SSOSamlGuard(
        {
          getProviderByTypeAndIdWithConfiguration: async (_type: string, id: number) =>
            id === PROVIDER_ID ? { samlConfiguration: configuration } : null,
        } as unknown as SSOService,
        { getUrl: async () => APP } as SettingsService,
        { verifyLicense: async () => undefined } as unknown as LicenseService,
        metrics,
        cookie,
        confirmation as never,
      );
      const dependencies = new Map<unknown, unknown>([
        [SESSION_STORE, store],
        [SsoAccountResolver, { resolveSsoUser }],
        [RbacService, { syncSsoRoles }],
        [SSOService, { recordSignInProvisioning }],
        [MetricsService, metrics],
      ]);
      const moduleRef = { get: (token: unknown) => dependencies.get(token) } as unknown as ModuleRef;
      instances = [new SSOSamlStrategy(moduleRef), new SSOSamlStrategy(moduleRef)];
    });
    afterEach(() => jest.restoreAllMocks());

    const response = () => ({ cookie: jest.fn(), clearCookie: jest.fn() });
    const context = (req: object, res: object) => new ExecutionContextHost([req, res]);

    /** What passport-saml's MultiSamlStrategy does: per-request options from the strategy, then a SAML instance. */
    function samlFor(instance: SSOSamlStrategy, req: SSOSamlRequest): Promise<SAML> {
      const passport = instance as unknown as {
        _options: {
          getSamlOptions: (r: SSOSamlRequest, done: (e: Error | null, o?: PassportSamlConfig) => void) => void;
        };
      };
      return new Promise((resolve, reject) =>
        passport._options.getSamlOptions(req, (error, options) =>
          error ? reject(error) : resolve(new SAML(options as ConstructorParameters<typeof SAML>[0])),
        ),
      );
    }

    /** A browser starting a sign-in on one instance: its cookie and the AuthnRequest the IdP receives. */
    async function startLogin(instance = instances[0], redirectTo = '/resources', purpose = '') {
      const req = {
        url: `/api/auth/sso/SAML/${PROVIDER_ID}/login?redirectTo=${redirectTo}${purpose}`,
        query: {},
        cookies: {},
      };
      const res = response();
      await guard.canActivate(context(req, res));
      const relayState = (req.query as { RelayState: string }).RelayState;
      const redirect = await (await samlFor(instance, req as SSOSamlRequest)).getAuthorizeUrlAsync(relayState, '', {});
      const request = idp.readAuthnRequest(redirect);
      return { cookie: res.cookie.mock.calls[0][1] as string, request, redirect };
    }

    /** The IdP's signed answer to a request, for a user. */
    const answer = (inResponseTo: string | null, signed: Signed = 'Assertion', extra: object = {}) =>
      idp.respond({
        audience: SP_ISSUER,
        recipient: CALLBACK,
        nameID: 'person',
        email: 'person@example.test',
        inResponseTo,
        sign: signed,
        ...extra,
      });

    let lastCallback: SSOSamlRequest | undefined;

    /** A browser posting a response to the callback on one instance, with whatever sign-in cookie it holds. */
    async function postCallback(
      instance: SSOSamlStrategy,
      cookie: string | undefined,
      body: { SAMLResponse: string; RelayState?: string | null },
    ) {
      const req = {
        url: `/api/auth/sso/SAML/${PROVIDER_ID}/callback`,
        query: {},
        cookies: cookie ? { [SamlLoginCookie.NAME]: cookie } : {},
        body,
      } as unknown as SSOSamlRequest;
      lastCallback = req;
      const res = response();
      try {
        await guard.canActivate(context(req, res));
        const { profile } = await (await samlFor(instance, req)).validatePostResponseAsync(body as never);
        if (!profile) throw new Error('no profile');
        return { user: await instance.validate(req, profile), req, res };
      } finally {
        expect(res.clearCookie).toHaveBeenCalledWith(SamlLoginCookie.NAME, expect.objectContaining({ path: '/' }));
      }
    }

    const expectNoAccountWork = () => {
      expect(resolveSsoUser).not.toHaveBeenCalled();
      expect(syncSsoRoles).not.toHaveBeenCalled();
      expect(recordSignInProvisioning).not.toHaveBeenCalled();
    };
    const pendingRequest = (id: string) => store.getEphemeralState(`saml-login:${PROVIDER_ID}:${id}`);

    it.each<[string, Signed, Partial<SsoSamlConfigurationRecord>]>([
      ['assertion-signed', 'Assertion', { wantAssertionsSigned: true, wantAuthnResponseSigned: false }],
      ['response-signed', 'Response', { wantAssertionsSigned: false, wantAuthnResponseSigned: true }],
    ])('completes a %s sign-in started on another instance and lands on its redirect', async (_n, signed, flags) => {
      Object.assign(configuration, flags);
      const { cookie, request, redirect } = await startLogin(instances[0]);
      // The IdP receives an opaque handle, not the redirect address.
      expect(request.relayState).toMatch(/^[\w-]{43}$/);
      expect(redirect).not.toContain('resources');
      expect(await pendingRequest(request.id)).not.toBeNull();

      const { user, req } = await postCallback(instances[1], cookie, {
        SAMLResponse: answer(request.id, signed),
        RelayState: request.relayState,
      });

      expect(user).toMatchObject({ id: 1 });
      expect(resolveSsoUser).toHaveBeenCalledTimes(1);
      expect(req.ssoSamlOptions?.loginState?.redirectTo).toBe(`${APP}/resources`);
      expect(await pendingRequest(request.id)).toBeNull();
    });

    it('confirms a signed-in user with a fresh login at the provider, without any account work', async () => {
      confirmation.begin.mockResolvedValueOnce({ userId: 1, sessionId: 'session-1' });
      const { cookie, request, redirect } = await startLogin(instances[0], '/account', '&purpose=identity-check');
      const xml = inflateRawSync(
        Buffer.from(new URL(redirect).searchParams.get('SAMLRequest') as string, 'base64'),
      ).toString();
      expect(xml).toContain('ForceAuthn="true"');

      const body = { SAMLResponse: answer(request.id), RelayState: request.relayState };
      const { req } = await postCallback(instances[1], cookie, body);

      expect(pendingSsoIdentityCheck(req)).toEqual({
        userId: 1,
        sessionId: 'session-1',
        redirectTo: `${APP}/account`,
        identity: { providerType: 'SAML', providerId: PROVIDER_ID, subject: 'person' },
      });
      expect((req as { ssoSessionContext?: unknown }).ssoSessionContext).toBeUndefined();
      expectNoAccountWork();
      // The answer works once.
      await expect(postCallback(instances[0], cookie, body)).rejects.toThrow();
    });

    it('does not start an identity check when nobody is signed in', async () => {
      confirmation.begin.mockRejectedValueOnce(new ForbiddenException('SsoConfirmationNotSignedIn'));
      await expect(startLogin(instances[0], '/account', '&purpose=identity-check')).rejects.toThrow(
        'SsoConfirmationNotSignedIn',
      );
    });

    it('rejects a replayed response on another instance, even with a kept copy of the cookie', async () => {
      const { cookie, request } = await startLogin(instances[0]);
      const body = { SAMLResponse: answer(request.id), RelayState: request.relayState };
      await postCallback(instances[1], cookie, body);
      for (const mock of [resolveSsoUser, syncSsoRoles, recordSignInProvisioning]) mock.mockClear();

      const error = await postCallback(instances[0], cookie, body).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      // Answered as a failed sign-in (401), not as a server fault.
      expect(SamlResponseCheck.isRefused(lastCallback, error)).toBe(true);
      expectNoAccountWork();
    });

    it('accepts only one of two copies of a response posted to two instances at once', async () => {
      const { cookie, request } = await startLogin(instances[0]);
      const body = { SAMLResponse: answer(request.id), RelayState: request.relayState };
      const results = await Promise.allSettled([
        postCallback(instances[0], cookie, body),
        postCallback(instances[1], cookie, body),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(resolveSsoUser).toHaveBeenCalledTimes(1);
      // The other copy was refused by node-saml, not lost to a store fault.
      const [refused] = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      const validating = {};
      SamlResponseCheck.validating(validating);
      expect(SamlResponseCheck.isRefused(validating, refused.reason)).toBe(true);
    });

    it('retires a request answered by a refused assertion and remembers that assertion in the shared store', async () => {
      const { cookie, request } = await startLogin(instances[0]);
      const SAMLResponse = answer(request.id, 'Assertion', { audience: 'https://other-sp.example.test' });
      const error = await postCallback(instances[0], cookie, { SAMLResponse, RelayState: request.relayState }).catch(
        (e: unknown) => e,
      );
      expect(error).toEqual(expect.objectContaining({ message: expect.stringMatching(/audience/i) }));
      expect(SamlResponseCheck.isRefused(lastCallback, error)).toBe(true);
      expect(await pendingRequest(request.id)).toBeNull();
      const assertionId = /<saml:Assertion ID="([^"]+)"/.exec(Buffer.from(SAMLResponse, 'base64').toString())?.[1];
      const recorded = `saml-login:${PROVIDER_ID}:${JSON.stringify(['assertion', idp.issuer, assertionId])}`;
      expect(await store.getEphemeralState(recorded)).not.toBeNull();
      expectNoAccountWork();
    });

    describe('a foreign site auto-submitting a valid assertion for the attacker’s own account', () => {
      it('is rejected in a browser with no pending sign-in', async () => {
        const attacker = await startLogin(instances[0]);
        await expect(
          postCallback(instances[1], undefined, {
            SAMLResponse: answer(attacker.request.id),
            RelayState: attacker.request.relayState,
          }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
        expectNoAccountWork();
        expect(failures).toHaveBeenCalledTimes(1);
        // The attacker's own request is untouched, so this browser could not have spent it.
        expect(await pendingRequest(attacker.request.id)).not.toBeNull();
      });

      it('is rejected in a browser with its own pending sign-in, which it cannot spend', async () => {
        const victim = await startLogin(instances[0]);
        const attacker = await startLogin(instances[0]);
        // Wrong RelayState: refused before the assertion is read.
        await expect(
          postCallback(instances[1], victim.cookie, {
            SAMLResponse: answer(attacker.request.id),
            RelayState: attacker.request.relayState,
          }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
        // Even with the victim's handle, the assertion answers another request.
        await expect(
          postCallback(instances[1], victim.cookie, {
            SAMLResponse: answer(attacker.request.id),
            RelayState: victim.request.relayState,
          }),
        ).rejects.toThrow('InResponseTo is not valid');
        expectNoAccountWork();
        expect(await pendingRequest(victim.request.id)).not.toBeNull();
        expect(await pendingRequest(attacker.request.id)).not.toBeNull();
      });
    });

    it.each([
      ['carries no InResponseTo (IdP-initiated)', null, null],
      ['names a request ID that was never issued', '_never-issued', '_never-issued'],
      ['puts the ID only on the unsigned Response', 'pending', null],
    ])('rejects a response that %s', async (_name, inResponseTo, subjectInResponseTo) => {
      const { cookie, request } = await startLogin(instances[0]);
      const id = (value: string | null) => (value === 'pending' ? request.id : value);
      const error = await postCallback(instances[1], cookie, {
        SAMLResponse: answer(id(inResponseTo), 'Assertion', { subjectInResponseTo: id(subjectInResponseTo) }),
        RelayState: request.relayState,
      }).catch((e: unknown) => e);
      // node-saml's InResponseTo check refuses it (a 401), before the strategy's own comparison.
      expect(error).toEqual(expect.objectContaining({ message: expect.stringMatching(/InResponseTo/) }));
      expect(SamlResponseCheck.isRefused(lastCallback, error)).toBe(true);
      expectNoAccountWork();
    });

    it('keeps a failure to build the node-saml instance a server fault, not a refused response', async () => {
      const { cookie, request } = await startLogin(instances[0]);
      const req = {
        url: `/api/auth/sso/SAML/${PROVIDER_ID}/callback`,
        query: {},
        cookies: { [SamlLoginCookie.NAME]: cookie },
        body: { SAMLResponse: answer(request.id), RelayState: request.relayState },
      } as unknown as SSOSamlRequest;
      await guard.canActivate(context(req, response()));
      const passport = instances[1] as unknown as {
        _options: {
          getSamlOptions: (r: SSOSamlRequest, done: (e: Error | null, o?: PassportSamlConfig) => void) => void;
        };
      };
      // As MultiSamlStrategy does: the SAML instance is built inside the options callback, here with no IdP cert.
      const error = await new Promise<Error | null>((resolve) =>
        passport._options.getSamlOptions(req, (e, options) => {
          if (e) return resolve(e);
          new SAML({ ...(options as ConstructorParameters<typeof SAML>[0]), idpCert: '' });
          resolve(null);
        }),
      );
      expect(error).toEqual(expect.objectContaining({ message: expect.stringMatching(/idpCert/) }));
      expect(SamlResponseCheck.isRefused(req, error)).toBe(false);
    });

    it('rejects the first tab once a second sign-in started in the same browser', async () => {
      const first = await startLogin(instances[0]);
      const second = await startLogin(instances[0]);
      // The browser now holds only the second cookie.
      await expect(
        postCallback(instances[1], second.cookie, {
          SAMLResponse: answer(first.request.id),
          RelayState: first.request.relayState,
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expectNoAccountWork();
    });

    it('rejects a response whose request was issued for a sign-in that is no longer stored', async () => {
      const { cookie, request } = await startLogin(instances[0]);
      await store.takeLogoutState(`saml-login:${PROVIDER_ID}:${request.id}`);
      await expect(
        postCallback(instances[1], cookie, { SAMLResponse: answer(request.id), RelayState: request.relayState }),
      ).rejects.toThrow('InResponseTo is not valid');
      expectNoAccountWork();
    });
  });
}
