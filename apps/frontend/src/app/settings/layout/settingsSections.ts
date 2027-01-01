import type { SystemPermission } from '@attraccess/shared';

/**
 * The settings registry: the single source of truth for what a section is called, where it lives,
 * which group it belongs to and who may see it.
 *
 * The settings directory reads from here, so adding a section is one entry plus one route.
 */

export type SettingsGroupKey = 'instance' | 'access' | 'operations';

/** Group render order. A group with no sections is an orphan; the spec rejects it. */
export const SETTINGS_GROUPS: SettingsGroupKey[] = ['instance', 'access', 'operations'];

export interface SettingsSectionDef {
  /** Stable identifier, also the translation key for the directory row. */
  key: string;
  path: string;
  group: SettingsGroupKey;
  /** Every section is permissioned; the directory hides what the operator may not open. */
  permission: SystemPermission;
  /** The license module the section belongs to; the directory lists it only while that module is in effect. */
  licenseModule?: string;
}

export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  {
    key: 'general',
    path: '/settings/general',
    group: 'instance',
    permission: 'system.settings.manage',
  },
  {
    key: 'license',
    path: '/settings/license',
    group: 'instance',
    permission: 'system.settings.manage',
  },
  {
    key: 'email',
    path: '/settings/email',
    group: 'instance',
    permission: 'system.settings.manage',
  },
  {
    key: 'messaging',
    path: '/settings/messaging',
    group: 'instance',
    permission: 'system.settings.manage',
  },
  // Read-only, so it is the one section with no save bar. It stays a section rather than becoming a
  // panel on General because an aside is reference material *for the fields beside it*, and ten
  // instance-wide facts about version, update status and totals are not that — they are what an
  // operator opens Settings to look up, which is a destination, not a footnote.
  {
    key: 'about',
    path: '/settings/about',
    group: 'instance',
    permission: 'system.settings.manage',
  },
  {
    key: 'security',
    path: '/settings/security',
    group: 'access',
    permission: 'system.settings.manage',
  },
  {
    key: 'readerSecurity',
    path: '/settings/reader-security',
    group: 'access',
    permission: 'system.settings.manage',
    licenseModule: 'attractap',
  },
  {
    key: 'roles',
    path: '/settings/roles',
    group: 'access',
    permission: 'system.settings.manage',
  },
  // SSO and Plugins keep the narrower permissions their old routes were gated on. Widening them to
  // `system.settings.manage` because they now share a frame would hand every settings operator two
  // capabilities the RBAC seed deliberately separates; the rail filters per section, so a mixed
  // frame costs nothing.
  {
    key: 'sso',
    path: '/settings/sso',
    group: 'access',
    permission: 'system.sso.manage',
    licenseModule: 'sso',
  },
  {
    key: 'monitoring',
    path: '/settings/monitoring',
    group: 'operations',
    permission: 'system.settings.manage',
  },
  {
    key: 'attractap',
    path: '/settings/attractap',
    group: 'operations',
    permission: 'system.settings.manage',
    licenseModule: 'attractap',
  },
  {
    key: 'auditLog',
    path: '/settings/audit-log',
    group: 'operations',
    permission: 'system.audit.read',
  },
  {
    key: 'plugins',
    path: '/settings/plugins',
    group: 'operations',
    permission: 'system.plugins.manage',
  },
];

/**
 * Every distinct permission that opens at least one section, in registry order.
 *
 * `/settings` is gated on *any* of these rather than on `system.settings.manage`, because the directory
 * is now the only door to SSO and Plugins: gating it on the general settings permission would hide
 * the entry from — and 403 — an operator who holds only `system.sso.manage`, whose section renders
 * perfectly well once they get there.
 *
 * Derived rather than written out, so a future section carrying a new permission opens the door by
 * existing instead of by someone remembering this list.
 */
export const SETTINGS_SECTION_PERMISSIONS: SystemPermission[] = [
  ...new Set(SETTINGS_SECTIONS.map((section) => section.permission)),
];
