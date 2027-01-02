import { hash, validateConfigurationLimits, validateDesired } from './validation';
import { OutputRoutingBusyError } from '../../outputs/controller';
import { RuntimeDiscovery } from '../identity/discovery';
import { type Snapshot } from '../types';

type DesiredMessage = {
  protocolVersion: number;
  revision: number;
  contentHash: string;
  snapshot: Snapshot;
};

/** The decoded desired message, or undefined when it is not valid JSON (JSON itself never decodes to undefined). */
function parseDesired(payload: Buffer): DesiredMessage | undefined {
  try {
    return JSON.parse(payload.toString('utf8'));
  } catch {
    return undefined;
  }
}

function isObsoleteRuntimePolicy(desired: unknown): boolean {
  return (
    !!desired &&
    typeof desired === 'object' &&
    !('snapshot' in desired) &&
    ('runtimeImageId' in desired || 'runtimePolicyToken' in desired)
  );
}

export abstract class RuntimeConfiguration extends RuntimeDiscovery {
  async receiveDesired(payload: Buffer): Promise<void> {
    if (this.workBlocked) return;
    await this.runConfigurationUpdate(async () => {
      const desired = parseDesired(payload);
      if (desired === undefined) return this.reportInvalidJson();
      if (this.workBlocked) return;
      // A retained message an older server published only to name the runtime image carries no configuration.
      if (isObsoleteRuntimePolicy(desired)) return;
      const redelivered =
        this.state.accepted?.revision === desired?.revision &&
        this.state.accepted?.contentHash === desired?.contentHash;
      // A stale revision is refused as stale, whatever else is wrong with it. A revision that is not a
      // positive integer is left to validation, which reports it as invalid.
      const revision = desired?.revision;
      if (Number.isSafeInteger(revision) && revision > 0 && (this.state.accepted?.revision ?? 0) > revision)
        return this.reportRejected(desired.revision, desired.contentHash, [
          { path: 'revision', code: 'stale_revision', message: 'configuration revision is stale' },
        ]);
      // Limits guard new revisions and rollbacks; what is already running is never refused for them.
      const limitErrors = redelivered ? [] : validateConfigurationLimits(desired);
      if (limitErrors.length) return this.reportRejected(desired.revision, desired.contentHash, limitErrors);
      const errors = validateDesired(desired);
      if (!errors.length && desired.contentHash !== hash(desired.snapshot))
        errors.push({ path: 'contentHash', code: 'hash_mismatch', message: 'content hash does not match snapshot' });
      if (!errors.length) errors.push(...(this.options.device.validate?.(desired.snapshot) ?? []));
      if (errors.length) return this.reportRejected(desired.revision, desired.contentHash, errors);
      if (
        this.state.accepted?.revision === desired.revision &&
        this.state.accepted.contentHash === desired.contentHash
      ) {
        await this.publishReport(desired.revision, desired.contentHash, []);
        return;
      }
      const installRouting =
        this.options.device.prepareConfiguration?.(desired.snapshot) ??
        (() => this.options.device.configure?.(desired.snapshot));
      // Keep the command barrier through this commit so old-revision commands cannot cross the boundary.
      try {
        await this.outputs.replaceConfiguration(async () => {
          this.outputs.assertConfigurationSafe(desired.snapshot);
          const accepted = {
            revision: desired.revision,
            contentHash: desired.contentHash,
            snapshot: desired.snapshot,
          };
          this.configurationPending = true;
          const resume = this.options.device.suspend?.();
          try {
            await this.queueStateUpdate(async () => {
              const manualOutputChannelIds = (this.state.manualOutputChannelIds ?? []).filter((id) =>
                accepted.snapshot.logicalChannels.some(
                  (channel) => channel.id === id && channel.capabilities.includes('output'),
                ),
              );
              await this.options.store.save({ ...this.state, accepted, manualOutputChannelIds });
              installRouting();
              this.state.accepted = accepted;
              this.state.manualOutputChannelIds = manualOutputChannelIds;
            });
          } finally {
            resume?.();
            this.configurationPending = false;
          }
        });
      } catch (error) {
        if (error instanceof OutputRoutingBusyError)
          return this.reportRejected(desired.revision, desired.contentHash, [
            { path: 'snapshot', code: 'outputs_busy', message: 'switch outputs off before changing their routing' },
          ]);
        return this.reportRejected(desired.revision, desired.contentHash, [
          { path: 'snapshot', code: 'configuration_commit_failed', message: 'failed to commit configuration' },
        ]);
      }
      await this.publishReport(desired.revision, desired.contentHash, []);
      await this.publishState();
    });
  }

  private reportInvalidJson(): Promise<void> {
    return this.reportRejected(0, '', [
      { path: '$', code: 'invalid_json', message: 'desired configuration is not valid JSON' },
    ]);
  }

  /**
   * Brings the outputs in line with the link state. While the link is down, a shutoff that fails stays pending: it
   * blocks readiness and commands, and heartbeats retry it. Once the server confirms the link, it is in charge again
   * and a shutoff that still fails no longer blocks. Disconnects never wait for the configuration lock.
   */
  protected async applyOutputPolicies(): Promise<void> {
    if (this.decommissioning) return;
    const applied = await this.outputs.applyDisconnectPolicies(this.connected);
    this.runtimeFailsafePending = !applied;
  }

  /** For startup and heartbeats: a read-only state volume must not stop them. */
  protected retryOutputPolicies(): Promise<void> {
    return this.applyOutputPolicies().catch(() => undefined);
  }

  protected async runConfigurationUpdate<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.configurationUpdates;
    let release!: () => void;
    this.configurationUpdates = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }
}
