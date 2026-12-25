import { WriteAdmissionError, type RuntimeState, type Snapshot, type WriteAdmission } from '../runtime/types';

import { type LogicalChannel } from './types';

export type OutputDisconnectOptions = {
  getSnapshot: () => Snapshot | undefined;
  getState: () => RuntimeState;
  saveState: () => Promise<void>;
};

/**
 * What outputs do while the server link is down. The link is down while MQTT is disconnected and, for a managed
 * runtime, until the server confirms the running image. Each output then takes its configured disconnect value:
 * `immediate` switches off at once, `hold` is never written, and `watchdog` switches off after its timeout.
 */
export abstract class OutputDisconnectPolicies {
  protected disconnected = false;

  protected outageGeneration = 0;

  protected readonly watchdogs = new Map<string, ReturnType<typeof setTimeout>>();

  /** Immediate shutoffs the hardware has not confirmed yet. */
  protected readonly pendingShutoffs = new Map<string, LogicalChannel>();

  protected abstract readonly options: OutputDisconnectOptions;

  abstract write(channel: LogicalChannel, value: boolean): Promise<boolean>;

  abstract writeWhileQueued(
    channel: LogicalChannel,
    value: boolean,
    onWritten?: () => void,
    onCommitted?: () => void,
    admit?: WriteAdmission,
  ): Promise<boolean>;

  abstract runForChannel<T>(channelId: string, operation: () => Promise<T>): Promise<T>;

  protected abstract cancelFeedbackChecks(): void;

  protected abstract finishPulses(): Promise<boolean>;

  protected abstract ignoreRejection(callback: () => Promise<unknown>): void;

  /**
   * Applies the disconnect policies when the link goes down and cancels pending watchdogs when it is back. Repeated
   * calls never postpone a watchdog; they only retry shutoffs that failed. False while a shutoff is outstanding.
   * Once the link is back the server is in charge again: a failed shutoff is retried once and then given up, so an
   * unreachable device cannot block configuration and commands.
   */
  async applyDisconnectPolicies(connected: boolean): Promise<boolean> {
    if (connected) {
      this.disconnected = false;
      this.outageGeneration++;
      this.watchdogs.forEach(clearTimeout);
      this.watchdogs.clear();
      const state = this.options.getState();
      if (state.outageStartedAt !== undefined) {
        delete state.outageStartedAt;
        await this.options.saveState().catch(() => undefined);
      }
      await this.retryShutoffs();
      this.pendingShutoffs.clear();
      return true;
    }
    if (this.disconnected) return this.retryShutoffs();
    this.disconnected = true;
    const outage = ++this.outageGeneration;
    const channels = (this.options.getSnapshot()?.logicalChannels ?? []).filter((channel) =>
      channel.capabilities.includes('output'),
    );
    // A runtime update replaces the process in the middle of an outage. Persisting its start keeps a watchdog
    // deadline across the restart instead of granting the new process a full timeout again.
    const state = this.options.getState();
    const timed = channels.some((channel) => channel.disconnectPolicy.mode === 'watchdog');
    if (timed) state.outageStartedAt ??= Date.now();
    const elapsed = Math.max(0, Date.now() - (state.outageStartedAt ?? Date.now()));
    let stateSaveFailed = false;
    for (const channel of channels) {
      if (channel.disconnectPolicy.mode === 'immediate') {
        try {
          if (!(await this.write(channel, false))) this.pendingShutoffs.set(channel.id, channel);
        } catch {
          // Continue the safety shutdown even when durable state cannot be updated for one output.
          stateSaveFailed = true;
        }
      }
      if (channel.disconnectPolicy.mode === 'watchdog')
        this.watchdogs.set(
          channel.id,
          setTimeout(
            () => this.expireWatchdog(channel, outage),
            Math.max(0, (channel.disconnectPolicy.timeoutMs ?? 0) - elapsed),
          ),
        );
    }
    if (stateSaveFailed) await this.options.saveState();
    else if (timed) await this.options.saveState().catch(() => undefined);
    return this.pendingShutoffs.size === 0;
  }

  /**
   * A confirmed runtime update stops this process: pulses end now (their timers would not survive it), manual
   * ownership and feedback checks end, and every output takes its disconnect value. False while a shutoff is
   * outstanding.
   */
  async applySwitchOver(): Promise<boolean> {
    this.cancelFeedbackChecks();
    const state = this.options.getState();
    const owned = Boolean(state.manualOutputChannelIds?.length);
    state.manualOutputChannelIds = [];
    const pulsesFinished = await this.finishPulses();
    const applied = await this.applyDisconnectPolicies(false);
    if (owned) await this.options.saveState();
    return pulsesFinished && applied;
  }

  /**
   * The controller is being removed and no server takes it over: every output switches off now, whatever its disconnect
   * policy. Pulses, watchdogs and feedback checks end. One unreachable output does not delay the others. False while
   * an output could not be switched off.
   */
  async applyDecommission(): Promise<boolean> {
    this.disconnected = true;
    this.outageGeneration++;
    this.watchdogs.forEach(clearTimeout);
    this.watchdogs.clear();
    this.cancelFeedbackChecks();
    const channels = (this.options.getSnapshot()?.logicalChannels ?? []).filter((channel) =>
      channel.capabilities.includes('output'),
    );
    const results = await Promise.all([
      this.finishPulses().catch(() => false),
      ...channels.map((channel) => this.write(channel, false).catch(() => false)),
    ]);
    return results.every(Boolean);
  }

  private expireWatchdog(channel: LogicalChannel, outage: number): void {
    this.watchdogs.delete(channel.id);
    const admit = () => {
      if (!this.disconnected || outage !== this.outageGeneration) throw new WriteAdmissionError('outage_ended');
    };
    this.ignoreRejection(() =>
      this.runForChannel(channel.id, async () => {
        admit();
        const written = await this.writeWhileQueued(channel, false, undefined, undefined, admit);
        if (!written) this.pendingShutoffs.set(channel.id, channel);
        return written;
      }),
    );
  }

  private async retryShutoffs(): Promise<boolean> {
    for (const [id, channel] of [...this.pendingShutoffs]) {
      try {
        if (await this.write(channel, false)) this.pendingShutoffs.delete(id);
      } catch {
        // Kept pending: the next call retries it.
      }
    }
    return this.pendingShutoffs.size === 0;
  }
}
