import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ConnectionErrorCause } from '../../shared/connection-error';
import type { SidecarClientConfig } from '../client/rest-client';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { DEPLOYMENT_CONNECTION, type DeploymentConnection, type DeploymentTrust } from './deployment-config';
import { CONNECTION_ROW_ID, type MatterConnection } from './entity';
import { normalizeUrl, type SettingsInput } from './validation';

export type PublicSettings = {
  url: string | null;
  credentialConfigured: boolean;
  credentialUpdatedAt: string | null;
  caCertificate: string | null;
  updatedAt: string | null;
  /**
   * `deployment`: the API's environment provides the connection (`MATTER_SIDECAR_URL` and a token); the settings are
   * read-only. `settings`: administrators configure it here.
   */
  source: 'deployment' | 'settings';
  /** With `deployment`: how the sidecar's certificate is trusted, or null when the URL is invalid. */
  deploymentTrust: DeploymentTrust | null;
  /** With `deployment`: what is wrong with the environment, naming variables only. */
  deploymentProblem: string | null;
};

export class MissingCredentialError extends Error {}
export class CredentialUnreadableError extends Error {
  constructor(
    message: string,
    readonly errorCause: ConnectionErrorCause,
    readonly technicalDetail: string | null = null,
  ) {
    super(message);
  }
}
/** The deployment provides the connection: the stored settings cannot be changed. */
export class ManagedByDeploymentError extends Error {
  constructor() {
    super(
      'The deployment provides the Matter sidecar connection; change it in the deployment, then restart Attraccess.',
    );
  }
}

/**
 * Reads and writes the one row of connection settings. The credential is encrypted at rest and never returned.
 * When the deployment provides the connection (see `readDeploymentConnection`), that wins and the row is locked.
 */
@Injectable()
export class MatterSettingsService {
  private readonly deployment: DeploymentConnection;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Optional() @Inject(DEPLOYMENT_CONNECTION) deployment?: DeploymentConnection,
  ) {
    this.deployment = deployment ?? { provided: false };
  }

  /** True when the deployment provides the connection and the stored settings are locked. */
  get managedByDeployment(): boolean {
    return this.deployment.provided;
  }

  private get storage() {
    return matterStorage(this.context);
  }

  async publicView(): Promise<PublicSettings> {
    const deployment = this.deployment;
    if (deployment.provided) {
      return {
        url: deployment.url,
        credentialConfigured: deployment.client !== null,
        credentialUpdatedAt: null,
        caCertificate: deployment.caCertificate,
        updatedAt: null,
        source: 'deployment',
        deploymentTrust: deployment.trust,
        deploymentProblem: deployment.problem,
      };
    }
    const stored = { source: 'settings' as const, deploymentTrust: null, deploymentProblem: null };
    const row = await this.storage.tables.connection.get(CONNECTION_ROW_ID);
    if (!row) {
      return {
        url: null,
        credentialConfigured: false,
        credentialUpdatedAt: null,
        caCertificate: null,
        updatedAt: null,
        ...stored,
      };
    }
    return {
      url: row.url,
      credentialConfigured: true,
      credentialUpdatedAt: row.credentialUpdatedAt,
      caCertificate: row.caCertificate,
      updatedAt: row.updatedAt,
      ...stored,
    };
  }

  /** The decrypted settings for the sidecar client, or null when nothing is configured. */
  async clientConfig(): Promise<SidecarClientConfig | null> {
    if (this.deployment.provided) {
      if (this.deployment.client) return this.deployment.client;
      throw new CredentialUnreadableError(
        `The deployment's Matter sidecar settings are wrong: ${this.deployment.problem}`,
        'deployment_settings',
        this.deployment.problem,
      );
    }
    const row = await this.storage.tables.connection.get(CONNECTION_ROW_ID);
    if (!row) return null;
    try {
      return {
        url: row.url,
        token: this.context.secrets.decrypt(row.encryptedCredential),
        caCertificate: row.caCertificate,
      };
    } catch {
      throw new CredentialUnreadableError(
        'The stored credential cannot be decrypted. Enter it again.',
        'credential_unreadable',
      );
    }
  }

  /** Read and write in one host transaction, so a concurrent save cannot slip between them. */
  save(input: SettingsInput, userId: number | null): Promise<{ credentialChanged: boolean; caChanged: boolean }> {
    if (this.deployment.provided) return Promise.reject(new ManagedByDeploymentError());
    return this.storage.transaction(async (tables) => {
      const existing = await tables.connection.get(CONNECTION_ROW_ID);
      if (!existing && input.credential === undefined) {
        throw new MissingCredentialError('credential: The credential is required for the first configuration.');
      }
      const now = new Date().toISOString();
      const url = normalizeUrl(input.url) as string;
      const caCertificate = input.caCertificate === undefined ? (existing?.caCertificate ?? null) : input.caCertificate;
      // The stored credential is only ever sent to the endpoint it was entered for. Otherwise anyone allowed to save
      // the settings could point the URL (or the trusted CA) at their own server and capture the sidecar's token.
      if (
        existing &&
        input.credential === undefined &&
        (url !== existing.url || caCertificate !== existing.caCertificate)
      ) {
        throw new MissingCredentialError(
          'credential: Enter the credential again when changing the URL or the CA certificate.',
        );
      }
      const credentialChanged = input.credential !== undefined;
      await tables.connection.upsert(
        {
          id: CONNECTION_ROW_ID,
          url,
          encryptedCredential: credentialChanged
            ? this.context.secrets.encrypt(input.credential as string)
            : (existing as MatterConnection).encryptedCredential,
          caCertificate,
          credentialUpdatedAt: credentialChanged || !existing ? now : existing.credentialUpdatedAt,
          updatedAt: now,
          updatedBy: userId,
        },
        { conflictOn: ['id'] },
      );
      return { credentialChanged, caChanged: caCertificate !== (existing?.caCertificate ?? null) };
    });
  }

  remove(): Promise<boolean> {
    if (this.deployment.provided) return Promise.reject(new ManagedByDeploymentError());
    return this.storage.transaction(async (tables) => (await tables.connection.delete({ id: CONNECTION_ROW_ID })) > 0);
  }

  /** Records a settings change. Details are flags only. A missing or failing audit sink never fails the request. */
  async audit(
    action: 'matter.connection_saved' | 'matter.connection_removed' | 'matter.connection_reconnect_requested',
    principal: PluginAuditPrincipal,
    details: Record<string, string | boolean> = {},
  ): Promise<void> {
    try {
      await this.context.audit?.record({
        action,
        operationId: randomUUID(),
        principal,
        outcome: 'succeeded',
        subject: { type: 'matter.connection', id: CONNECTION_ROW_ID },
        details,
      });
    } catch {
      this.context.logger.warn?.('Recording the Matter connection change in the audit log failed.');
    }
  }
}
