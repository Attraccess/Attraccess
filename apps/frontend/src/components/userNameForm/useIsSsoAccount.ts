import { useModuleLicense } from '../licenseRefusal/useModuleLicense';
import { isSsoLinkedUser } from './isSsoLinkedUser';

/**
 * Whether the account signs in with SSO now, which then manages its name, username and password. Without the SSO module
 * a linked account is a normal one; the link is kept. Used by the account's own page and by the user management.
 */
export function useIsSsoAccount(user: Parameters<typeof isSsoLinkedUser>[0]): boolean {
  const isSsoMissing = useModuleLicense('sso').status === 'missing';
  return !isSsoMissing && isSsoLinkedUser(user);
}
