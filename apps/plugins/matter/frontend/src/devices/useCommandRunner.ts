import { useCallback, useEffect, useRef, useState } from 'react';
import type { CommandArgs, CommandOutcomeView, ProfileKey } from '../../../shared/profiles';
import { MatterApiError } from '../matterApi';
import { executeCommand, getCommand } from './commandApi';
import { newCommandId } from './commandId';

/** How often a command without a result is asked for again. */
export const COMMAND_POLL_MS = 1_500;

export interface CommandRunner {
  /** The last command of this capability the server knows. A pending one stays while a next one is not taken. */
  view: CommandOutcomeView | null;
  /** Why the last attempt was refused, or that it got no answer. */
  failure: unknown;
  /** No answer arrived: whether the command was taken is unknown until it is asked for again. */
  unanswered: boolean;
  /** The command that is being sent, null when none is. */
  sending: string | null;
  send: (command: string, args?: CommandArgs) => Promise<void>;
}

/** An answer that does not say whether the server took the command: nothing arrived, or a gateway answered. */
const isUnanswered = (error: unknown) =>
  !(error instanceof MatterApiError) ||
  (error.code === null ? error.status === 0 || error.status >= 500 : error.code === 'network');

/**
 * Sends the commands of one capability and follows the last one until it has a result. Every user action gets a fresh
 * command ID; while an action has no answer, pressing the same button again reuses its ID, so the server sends it at
 * most once. A command without a result is polled; after an uncertain result a change of `stateVersion` asks again, for
 * a late report.
 */
export function useCommandRunner(
  nodeId: string,
  endpointId: number,
  profileKey: ProfileKey,
  stateVersion: unknown,
): CommandRunner {
  const [view, setView] = useState<CommandOutcomeView | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [unanswered, setUnanswered] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const busy = useRef(false);
  const pending = useRef<{ action: string; commandId: string } | null>(null);
  const latest = useRef<string | null>(null);

  const send = useCallback(
    async (command: string, args?: CommandArgs) => {
      // A double click arrives before the buttons are disabled.
      if (busy.current) return;
      busy.current = true;
      setSending(command);
      const action = JSON.stringify([command, args ?? {}]);
      const commandId = pending.current?.action === action ? pending.current.commandId : newCommandId();
      pending.current = { action, commandId };
      // A command without a result stays followed until the server takes this one: a refusal must not hide how it ends.
      setView((shown) => (shown?.result === null ? shown : null));
      setFailure(null);
      setUnanswered(false);
      const answered = (next: CommandOutcomeView) => {
        pending.current = null;
        latest.current = next.commandId;
        setView(next);
      };
      try {
        // `confirm`: unlocking the test controls was the user's explicit confirmation.
        answered(await executeCommand(nodeId, endpointId, { commandId, profileKey, command, args, confirm: true }));
      } catch (error) {
        if (!isUnanswered(error)) {
          pending.current = null;
          setFailure(error);
        } else {
          try {
            answered(await getCommand(commandId));
          } catch {
            // Not (yet) known to the server: the ID is kept for the next press.
            setFailure(error);
            setUnanswered(true);
          }
        }
      } finally {
        busy.current = false;
        setSending(null);
      }
    },
    [nodeId, endpointId, profileKey],
  );

  const refresh = useCallback(async (commandId: string) => {
    try {
      const next = await getCommand(commandId);
      if (latest.current === commandId) setView(next);
    } catch {
      // The next poll or state change asks again; the last known outcome stays.
    }
  }, []);

  const commandId = view?.commandId;
  const pendingResult = view !== null && view.result === null;
  useEffect(() => {
    if (!commandId || !pendingResult) return;
    const timer = setInterval(() => void refresh(commandId), COMMAND_POLL_MS);
    return () => clearInterval(timer);
  }, [commandId, pendingResult, refresh]);

  const awaitsLateReport = view?.uncertainActuation === true && view.lateReport?.matchesRequested !== true;
  useEffect(() => {
    if (commandId && awaitsLateReport) void refresh(commandId);
  }, [stateVersion, commandId, awaitsLateReport, refresh]);

  return { view, failure, unanswered, sending, send };
}
