import { generateMcpTools, McpTool, OpenApiDocument } from './openapi-tools';
import { buildHostOpenApiDocument } from './host-openapi-document.test-fixture';

/**
 * Operations the retired hand-reviewed manifest denied. The rules (session-only, no auth metadata, technical
 * exclusions, `@NotAnMcpTool`) must keep every one of them out of the tool list.
 */
const FORMERLY_DENIED = [
  'BillingController_streamEvents',
  'GlobalFlowLogsController_streamAll',
  'GlobalFlowLogsController_streamEvents',
  'PluginController_addRegistry',
  'PluginController_installPackage',
  'PluginController_installPackageSpec',
  'PluginController_removeInstalledPackage',
  'PluginController_removePackageGraph',
  'PluginController_removeRegistry',
  'PluginController_replaceInstalledPackage',
  'PluginController_setUpdatePolicy',
  'PluginController_updateInstalledPackageOverride',
  'PluginController_updateInstalledPackagePolicy',
  'PluginController_updateInstalledPackageSpec',
  'ResourceFlowLogsController_streamEvents',
  'SSEController_streamEvents',
  'acceptInvitation',
  'approveMcpOAuthRequest',
  'changePasswordViaResetToken',
  'changeUnverifiedEmail',
  'changeUserEmail',
  'checkRecoveryKey',
  'confirmDeleteAccount',
  'consumeLogoutResult',
  'createApiToken',
  'createOneResource',
  'createOneUser',
  'createProject',
  'createSecureBootKeys',
  'createSession',
  'createSessionWithPasskey',
  'deleteMetricsApiKey',
  'deletePasskey',
  'deletePlugin',
  'denyMcpOAuthRequest',
  'disableTwoFactor',
  'discoverAuthentikOidc',
  'discoverKeycloakOidc',
  'downloadCompanionBinary',
  'downloadFirmwareBinary',
  'downloadRecoveryKey',
  'downloadSigningKeyBackup',
  'endSession',
  'formImagesGet',
  'formImagesUpload',
  'formPhotoGetImage',
  'formPhotoGetPage',
  'formPhotoRemoveImage',
  'formPhotoUpload',
  'generateMetricsApiKey',
  'getFirmwareBinary',
  'getFrontendPluginFile',
  'getLogo',
  'getLogoutCapability',
  'getMcpOAuthRequest',
  'getPasskeyAuthenticationOptions',
  'getPasskeyRegistrationOptions',
  'getReaderCrashReportCoredump',
  'getResourceMeteringLive',
  'getSecureBootKeys',
  'getSsoLogoutUrls',
  'getTwoFactorStatus',
  'inviteUsersFromCsv',
  'linkUserToExternalAccount',
  'listApiTokens',
  'listPasskeys',
  'loginWithOidc',
  'loginWithSaml',
  'logoutEverywhere',
  'messagingLive',
  'notificationsLive',
  'oidcBackchannelLogout',
  'oidcFrontchannelLogout',
  'oidcLoginCallback',
  'oidcPostLogout',
  'pushGetVapidConfig',
  'pushReplaceVapidKeys',
  'rebootHost',
  'refreshSession',
  'startSecureConversion',
  'retrySecureConversion',
  'renamePasskey',
  'requestDeleteAccount',
  'requestPasswordReset',
  'resendVerificationEmail',
  'restoreSecureBootKeys',
  'retryPlugin',
  'revokeApiToken',
  'samlLoginCallback',
  'samlPostLogout',
  'samlRedirectLogout',
  'setSumUpApiKey',
  'setUserPassword',
  'setupTwoFactor',
  'shutdownHost',
  'ssoOidcDeleteUser',
  'ssoOidcLogout',
  'ssoOidcUpdatePermissions',
  'ssoSamlDeleteUser',
  'ssoSamlLogout',
  'ssoSamlUpdatePermissions',
  'sumUpTopUpCallback',
  'supervisionLive',
  'updateApiToken',
  'updateOneResource',
  'updateProject',
  'uploadPlugin',
  'verifyEmail',
  'verifyPasskeyRegistration',
  'verifyTwoFactor',
];

describe('MCP tools of the real host OpenAPI document', () => {
  let document: OpenApiDocument;
  let tools: Map<string, McpTool>;

  beforeAll(async () => {
    document = await buildHostOpenApiDocument();
    tools = new Map(generateMcpTools(document).tools.map((tool) => [tool.name, tool]));
  }, 240_000);

  it('exposes none of the operations that used to be denied', () => {
    expect(FORMERLY_DENIED.filter((id) => tools.has(id))).toEqual([]);
  });

  it('still finds every formerly denied operation in the document, so a rename cannot hide one from this check', () => {
    const ids = new Set(
      Object.values(document.paths ?? {}).flatMap((item) =>
        Object.values(item).map((operation) => (operation as { operationId?: string } | undefined)?.operationId),
      ),
    );
    expect(FORMERLY_DENIED.filter((id) => !ids.has(id))).toEqual([]);
  });

  it('keeps changes of the own sign-in and the two-factor policy to browser sessions', () => {
    for (const id of ['changeMyPassword', 'changeMyEmail', 'getTwoFactorPolicy', 'setTwoFactorPolicy']) {
      expect(tools.has(id)).toBe(false);
    }
  });

  it('still offers deleting a user, which refuses accounts with more permissions', () => {
    expect(tools.get('deleteUser')?.auth).toEqual({ all: ['users.delete'], any: [] });
  });

  it('carries a class-level requirement to the tools of that controller', () => {
    expect(tools.get('mqttServersGetAll')?.auth).toEqual({ all: ['resources.update'], any: [] });
  });

  it('keeps the MQTT connection test out: a network probe that may send a saved password', () => {
    const operation = Object.values(document.paths ?? {})
      .flatMap((item) => Object.values(item) as Array<{ operationId?: string; 'x-mcp-exclude'?: { reason?: string } }>)
      .find((candidate) => candidate?.operationId === 'mqttServersTestConnection');
    expect(operation?.['x-mcp-exclude']?.reason).toEqual(expect.any(String));
    expect(tools.has('mqttServersTestConnection')).toBe(false);
  });

  it('shows the license modules but leaves switching them to the settings page', () => {
    expect(tools.get('listLicenseModules')?.auth).toEqual({ all: ['system.settings.manage'], any: [] });
    expect(tools.has('setLicenseModuleEnabled')).toBe(false);
  });

  it('lets plugin managers and settings managers read the plugin system status', () => {
    expect(tools.get('getPluginSystemStatus')?.auth).toEqual({
      all: [],
      any: ['system.plugins.manage', 'system.settings.manage'],
    });
  });

  it('still exposes ordinary reads, writes and the introducer operations', () => {
    for (const id of [
      'getAllResources',
      'getOneResourceById',
      'resourceIntroducersIsIntroducer',
      'resourceIntroducersGrant',
      'resourceIntroductionsGrant',
    ]) {
      expect(tools.has(id)).toBe(true);
    }
  });

  it.each(['archiveResourceMeter', 'restoreResourceMeter', 'deleteResourceMeter'])(
    'offers %s only to callers who may edit the resource, not to billing managers',
    (operationId) => {
      expect(tools.get(operationId)?.auth).toEqual({ all: ['resources.update'], any: [] });
    },
  );

  it('keeps an introducer operation open to any signed-in caller, and a permission-bound one bound', () => {
    expect(tools.get('resourceIntroducersIsIntroducer')?.auth).toEqual({ all: [], any: [] });
    expect(tools.get('resourceIntroducersGrant')?.auth).toEqual({ all: ['resources.access.manage'], any: [] });
  });

  it('exposes no tool that needs a session, and no public route', () => {
    const sessionOnly = new Set<string>();
    for (const item of Object.values(document.paths ?? {})) {
      for (const operation of Object.values(item)) {
        const op = operation as { operationId?: string; 'x-attraccess-auth'?: { sessionOnly?: boolean } } | undefined;
        if (op?.operationId && (op['x-attraccess-auth']?.sessionOnly || !op['x-attraccess-auth'])) {
          sessionOnly.add(op.operationId);
        }
      }
    }
    expect([...tools.keys()].filter((id) => sessionOnly.has(id))).toEqual([]);
  });

  it('keeps the optional preview wording off the required role path parameter', () => {
    const schemas = (document as { components?: { schemas?: Record<string, { description?: string }> } }).components
      ?.schemas;
    expect(schemas?.PasswordPolicyRole?.description).toBeUndefined();
  });
});
