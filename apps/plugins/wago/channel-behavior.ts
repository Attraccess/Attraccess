type ChannelBehavior = {
  capabilities: readonly string[];
  pulse?: { durationMs: number };
};

/** Preset names describe how a channel was created; its settings determine behavior. */
export function outputBehavior(channel: ChannelBehavior): 'switched' | 'pulsed' | null {
  if (!channel.capabilities.includes('output')) return null;
  // Treat inconsistent legacy pulse settings as pulsed too, so they cannot latch on.
  return channel.capabilities.includes('pulse') || channel.pulse !== undefined ? 'pulsed' : 'switched';
}

export function supportsOutputAction(channel: ChannelBehavior, action: 'set' | 'pulse'): boolean {
  const behavior = outputBehavior(channel);
  return behavior === 'switched'
    ? action === 'set'
    : behavior === 'pulsed' && action === 'pulse' && !pulseBehaviorError(channel.capabilities, channel.pulse);
}

export type CommandChannel = ChannelBehavior & { enabled?: boolean };
export type CommandChannelError = { field: 'channelId' | 'action'; message: string };

/**
 * The one rule for whether a configured channel can run a command node's operation: why it cannot, or null when it
 * can. Command execution, configuration impacts and diagnostics all use it, so they never disagree. `release`
 * exists only for manual commands and needs an enabled output; `set` and `pulse` must also match the channel's
 * behavior.
 */
export function commandActionError(
  channel: CommandChannel | undefined,
  action: unknown,
  manual = false,
): CommandChannelError | null {
  if (!channel) return { field: 'channelId', message: 'The selected Logical Channel no longer exists.' };
  if (!channel.capabilities.includes('output') || channel.enabled === false)
    return { field: 'channelId', message: 'The selected Logical Channel no longer supports output commands.' };
  if (manual && action === 'release') return null;
  if (action !== 'set' && action !== 'pulse') return { field: 'action', message: 'A supported operation is required.' };
  if (supportsOutputAction(channel, action)) return null;
  return {
    field: 'action',
    message:
      outputBehavior(channel) === 'pulsed'
        ? action === 'set'
          ? 'This channel is configured as pulsed. Reopen this node and explicitly select Trigger pulse, or change the channel to switched behavior and publish it.'
          : 'This pulsed channel has invalid pulse settings. Correct and publish its controller configuration.'
        : 'This channel is configured as switched. Reopen this node and explicitly select Turn on / turn off, or change the channel to pulsed behavior and publish it.',
  };
}

/** Shared by API acceptance and persisted CC100 configuration validation. */
export function pulseBehaviorError(capabilities: readonly string[], pulse: unknown): string | undefined {
  if (!capabilities.includes('pulse') && pulse === undefined) return undefined;
  const duration =
    pulse && typeof pulse === 'object' && !Array.isArray(pulse)
      ? (pulse as { durationMs?: unknown }).durationMs
      : undefined;
  if (
    !capabilities.includes('output') ||
    !capabilities.includes('pulse') ||
    typeof duration !== 'number' ||
    !Number.isSafeInteger(duration) ||
    duration <= 0
  )
    return 'Pulsed behavior requires output and pulse capabilities and a positive integer durationMs.';
  return undefined;
}
