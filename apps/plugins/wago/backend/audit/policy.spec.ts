import { validatePluginAuditDomainDeclaration } from '@attraccess/plugins-backend-sdk';
import { WAGO_AUDIT_DOMAIN } from './policy';
import { WAGO_PRESETS } from '../configuration/model';

describe('WAGO audit domain declaration', () => {
  it('satisfies the host audit domain contract', () => {
    expect(() => validatePluginAuditDomainDeclaration(WAGO_AUDIT_DOMAIN)).not.toThrow();
  });

  it('declares the wago domain with localized labels', () => {
    expect(WAGO_AUDIT_DOMAIN.domain).toBe('wago');
    expect(WAGO_AUDIT_DOMAIN.labels).toEqual({ en: 'WAGO controllers', de: 'WAGO-Controller' });
  });

  it('declares every controller action with the controller subject and no undeclared actions', () => {
    const actions = WAGO_AUDIT_DOMAIN.actions.map((entry) => entry.action);
    for (const action of [
      'wago.claim',
      'wago.unclaim',
      'wago.forced_unclaim',
      'wago.manual_revocation_confirmed',
      'wago.credential_rotation',
      'wago.network_change',
      'wago.network_credential_retirement',
      'wago.manual_credential_fallback',
      'wago.publication',
      'wago.forced_publication',
      'wago.rollback',
      'wago.rejection_acknowledgement',
      'wago.preset_application',
      'wago.preset_reapplication',
      'wago.profile_creation',
      'wago.profile_change',
      'wago.manual_command',
      'wago.runtime_update',
    ])
      expect(actions).toContain(action);
    expect(actions).toHaveLength(30);
  });

  it('allows only the removal mode as detail of the manual revocation confirmation', () => {
    const entry = WAGO_AUDIT_DOMAIN.actions.find((item) => item.action === 'wago.manual_revocation_confirmed');
    expect(entry?.subjectTypes).toEqual(['wago.controller']);
    expect(entry?.details).toEqual({ removal: { type: 'string', oneOf: ['cleanup', 'force'] } });
  });

  it('declares every commissioning action with the commissioning subject', () => {
    const commissioning = WAGO_AUDIT_DOMAIN.actions.filter((entry) => entry.action.startsWith('wago.commissioning.'));
    expect(commissioning.map((entry) => entry.action)).toEqual(
      [
        'install',
        'recover',
        'security_inspect',
        'security_review',
        'security_apply',
        'security_recover',
        'root_recovery',
        'setup',
        'setup_stop',
        'platform_inspect',
        'platform_activate',
        'platform_recover',
      ].map((action) => `wago.commissioning.${action}`),
    );
    for (const entry of commissioning) {
      expect(entry.subjectTypes).toEqual(['wago.commissioning']);
      expect(entry.details ?? {}).toEqual({});
    }
  });

  it('binds preset identifiers to the shipped preset catalog', () => {
    const presetApplication = WAGO_AUDIT_DOMAIN.actions.find((entry) => entry.action === 'wago.preset_application');
    expect(presetApplication?.details?.presetId).toEqual({
      type: 'string',
      oneOf: WAGO_PRESETS.map((preset) => preset.id),
    });
  });

  it('allows only identifier-shaped detail fields, never names or payloads', () => {
    const allowed = new Set(WAGO_AUDIT_DOMAIN.actions.flatMap((entry) => Object.keys(entry.details ?? {})));
    expect([...allowed].sort()).toEqual(
      [
        'after.logicalChannelCount',
        'after.physicalPointCount',
        'before.logicalChannelCount',
        'before.physicalPointCount',
        'channelId',
        'commandId',
        'buildId',
        'imageId',
        'installerSha256',
        'phase',
        'previousRuntimeVersion',
        'runtimeVersion',
        'failure',
        'operation',
        'presetId',
        'profileId',
        'profileVersion',
        'removal',
        'result',
        'revision',
        'sourceRevision',
      ].sort(),
    );
  });
});
