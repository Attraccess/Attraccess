import type { UserRoleSource } from './user-role';

export interface PermissionRecord {
  key: string;
  label: string;
  description: string;
  category: string;
  /** Name of the plugin that declared the permission; null for core permissions. */
  pluginName: string | null;
  /** German texts and category headings of a plugin permission; core permissions are translated by the frontend. */
  labelDe: string | null;
  descriptionDe: string | null;
  categoryLabel: string | null;
  categoryLabelDe: string | null;
  /** False while the declaring plugin is not loaded: the key then grants nothing and is hidden from catalogs. */
  available: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface RolePermissionRecord {
  id: number;
  roleId: number;
  permissionKey: string;
  createdAt: Date;
}

export interface RoleRecord {
  id: number;
  key: string;
  name: string;
  description: string;
  isSystemManaged: boolean;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
  /** Present when the role was read together with the permissions it grants. */
  rolePermissions?: RolePermissionRecord[];
}

export interface RoleWithUserCount extends RoleRecord {
  userCount: number;
}

export interface UserRoleRecord {
  id: number;
  userId: number;
  roleId: number;
  source: UserRoleSource;
  ssoProviderType: string | null;
  ssoProviderId: number | null;
  externalValue: string | null;
  createdAt: Date;
  updatedAt: Date;
  role?: RoleRecord;
}

export interface SsoRoleAssignmentTarget {
  roleKey: string;
  externalValue?: string | null;
}

export interface SsoRoleChanges {
  added: string[];
  removed: string[];
  updated: string[];
}

/** What happens to the roles an SSO provider gave when the provider is deleted. */
export enum SsoRoleHandling {
  DELETE = 'delete',
  CONVERT = 'convert',
}

/** An SSO-sourced role assignment of one provider, with the state of its user. */
export interface SsoProviderAssignmentRecord {
  id: number;
  userId: number;
  roleId: number;
  roleKey: string;
  userDeleted: boolean;
  userDisabled: boolean;
  createdAt: Date;
}

/** What deleting a provider did to its role assignments. */
export interface SsoRoleRelease {
  /** The choice the caller sent; null when the provider had no assignments to decide about. */
  handling: SsoRoleHandling | null;
  /** Users who are not deleted and held a role through the provider. */
  affectedUsers: number;
  /** True when an administrator's role became manual instead of being deleted. */
  administratorKept: boolean;
}

/** What happens to the users who sign in with an SSO provider that is being deleted. */
export enum SsoUserHandling {
  /** Their link is removed; they set a password to sign in again. */
  KEEP = 'keep',
  /** Their accounts are deleted, those that may not be deleted are kept. */
  DELETE = 'delete',
}

/** What a provider deletion did with its users. Counts only, no names. */
export interface SsoUserRelease {
  /** The choice the caller sent; null when no user was linked. */
  handling: SsoUserHandling | null;
  linked: number;
  /** Kept accounts whose link was removed. */
  kept: number;
  deleted: number;
}
