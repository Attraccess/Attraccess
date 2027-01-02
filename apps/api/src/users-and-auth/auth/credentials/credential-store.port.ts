import type {
  CredentialRecord,
  NewCredential,
  SsoCredentialRecord,
  SSOProviderType,
  TotpCredentialRecord,
} from '@attraccess/application-models';
import type { TransactionContext } from '../../../database/transaction-context';

/** An identity at an SSO provider. */
export type SsoIdentity = { providerType: SSOProviderType; providerId: number; subject: string };

/** DI token for the {@link CredentialStore}. */
export const CREDENTIAL_STORE = Symbol.for('attraccess.auth.credential-store');

/** Where the password and single sign-on credentials of users live. Password hashes only leave through verification. */
export interface CredentialStore {
  findUserIdBySso(providerType: SSOProviderType, providerId: number, subject: string): Promise<number | null>;
  findSso(userId: number, context?: TransactionContext): Promise<SsoCredentialRecord | null>;
  /** The users who are not deleted and are linked to the provider. */
  findSsoUserIds(providerType: SSOProviderType, providerId: number, context?: TransactionContext): Promise<number[]>;
  removeSsoByProvider(providerType: SSOProviderType, providerId: number, context: TransactionContext): Promise<void>;
  removeSsoByUser(userId: number, context: TransactionContext): Promise<void>;
  /**
   * Locks an SSO provider against its deletion until the transaction ends; false when there is no such provider. Take
   * it before {@link lockSsoLink} and the administrator guard.
   */
  lockSsoProvider(providerId: number, context: TransactionContext): Promise<boolean>;
  /** Queues with role syncs and disconnects of the user's SSO link until the transaction ends. */
  lockSsoLink(userId: number, context: TransactionContext): Promise<void>;
  updateSsoSubject(credentialId: number, subject: string): Promise<void>;
  /** Whether a passkey, an API token or an MCP client could act as the user, besides the credentials listed here. */
  hasOtherAccess(userId: number): Promise<boolean>;
  /** Makes the SSO identity the only way to sign in: replaces an existing SSO link and removes the local password. */
  replaceWithSso(userId: number, link: SsoIdentity, context: TransactionContext): Promise<void>;
  /**
   * The bcrypt hash of the user's local password, for verification only. Null when the user has no local password
   * credential; an empty string when the credential exists without a hash.
   */
  findLocalPasswordHash(userId: number): Promise<string | null>;
  /**
   * Adds a credential, in the caller's transaction when one is given. An SSO link is refused when its provider is
   * gone; while it is being deleted, the addition waits for that.
   */
  add(userId: number, credential: NewCredential, context?: TransactionContext): Promise<CredentialRecord>;
  /**
   * Sets the local password hash (creating the credential when there is none). With `rememberPrevious` > 0 the
   * replaced hash is archived to the password history, which then keeps only that many entries, all in the same
   * atomic step as the change: a failure leaves the old password and the history as they were.
   */
  replaceLocalPassword(
    userId: number,
    passwordHash: string,
    options: { rememberPrevious: number },
    context?: TransactionContext,
  ): Promise<void>;
  removeLocalPassword(userId: number): Promise<void>;
  remove(credentialId: number): Promise<void>;
}

/** DI token for the {@link TotpStore}. */
export const TOTP_STORE = Symbol.for('attraccess.auth.totp-store');

/** Where the authenticator-app enrollments of users live. */
export interface TotpStore {
  find(userId: number): Promise<TotpCredentialRecord | null>;
  /** Stores a new (not yet enabled) secret, replacing a previous enrollment of the user. */
  saveSetup(userId: number, encryptedSecret: string): Promise<void>;
  /** Stores the secret of a new authenticator app next to the enabled one, which keeps working until it is confirmed. */
  savePendingSecret(credentialId: number, encryptedSecret: string | null): Promise<void>;
  /** Makes the given secret the enabled one and drops the pending secret. */
  replaceSecret(credentialId: number, encryptedSecret: string, enabledAt: Date): Promise<void>;
  markEnabled(credentialId: number, enabledAt: Date): Promise<void>;
  remove(credentialId: number): Promise<void>;
}
