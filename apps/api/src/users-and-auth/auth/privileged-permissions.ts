/** Privileged = any effective permission outside the basic `resources.*` namespace. */
export function isPrivilegedPermissionSet(permissions: ReadonlySet<string> | undefined | null): boolean {
  if (!permissions || permissions.size === 0) return false;
  return [...permissions].some((permission) => !permission.startsWith('resources.'));
}
