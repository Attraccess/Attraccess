import { RuntimeContext } from '../context';
import { CAPABILITIES, CREDENTIAL_EPOCH, DiscoveryClaim } from './protocol';
import { runtimeVersion } from '../../../manifest.json';

/** When a claim runs out; undefined without an expiry, null for one that is not valid now. */
function claimExpiry(expiresAt: unknown): number | null | undefined {
  if (expiresAt === undefined) return undefined;
  const expiry = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN;
  const left = expiry - Date.now();
  return Number.isFinite(expiry) && new Date(expiry).toISOString() === expiresAt && left > 0 && left <= 60_000
    ? expiry
    : null;
}

export abstract class RuntimeDiscovery extends RuntimeContext {
  async receiveClaim(credentials: DiscoveryClaim): Promise<void> {
    this.state.credentials = credentials;
    await this.saveState();
  }

  async receiveDiscoveryClaim(payload: Buffer): Promise<DiscoveryClaim | undefined> {
    let claim: unknown;
    try {
      claim = JSON.parse(payload.toString('utf8'));
    } catch {
      return undefined;
    }
    if (!claim || typeof claim !== 'object') return undefined;
    const { username, password, configuration, acknowledgementToken, expiresAt, credentialEpoch } = claim as Record<
      string,
      unknown
    >;
    if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) return undefined;
    if (
      credentialEpoch !== undefined &&
      (typeof credentialEpoch !== 'string' || !CREDENTIAL_EPOCH.test(credentialEpoch))
    )
      return undefined;
    const expiry = claimExpiry(expiresAt);
    if (expiry === null) return undefined;
    const namespace =
      configuration && typeof configuration === 'object'
        ? (configuration as Record<string, unknown>).namespace
        : undefined;
    if (namespace !== undefined && (typeof namespace !== 'string' || !namespace)) return undefined;
    const credentials: DiscoveryClaim = {
      username,
      password,
      ...(typeof namespace === 'string' ? { prefix: namespace } : {}),
      ...(typeof credentialEpoch === 'string' ? { credentialEpoch } : {}),
    };
    this.state = await this.options.store.load();
    let saved = false;
    await this.queueStateUpdate(async () => {
      if (expiry !== undefined && expiry <= Date.now()) return;
      if (this.state.credentials?.credentialEpoch && !credentialEpoch) return;
      this.state.credentials = credentials;
      await this.options.store.save(this.state);
      saved = true;
    });
    if (!saved) return undefined;
    if (typeof acknowledgementToken === 'string' && acknowledgementToken)
      await this.options.transport.publish(`${this.discoveryClaimTopic()}/ack`, { acknowledgementToken });
    return credentials;
  }

  public publishDiscoveryAnnouncement(sequence = Date.now()): Promise<void> {
    return this.options.transport.publish(
      this.discoveryTopic(),
      {
        hardwareId: this.options.hardwareId,
        pairingCode: this.options.pairingCode,
        enrollmentSecret: this.options.enrollmentSecret,
        protocolVersion: '1.0.0',
        runtimeVersion,
        capabilities: CAPABILITIES,
        sequence,
      },
      { retain: true },
    );
  }

  discoveryClaimTopic(): string {
    return `${this.discoveryTopic()}/claim`;
  }

  protected discoveryTopic(): string {
    return `${this.options.prefix.replace(/^\/+|\/+$/g, '')}/discovery/${this.options.hardwareId}`;
  }
}
