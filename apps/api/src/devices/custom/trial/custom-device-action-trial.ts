// The test tools: they use a definition as it stands in the form, with the secrets of the saved device where the form
// has none. Nothing is stored. What both kinds do alike is here: `http-device-trial.service.ts` and
// `mqtt-device-trial.service.ts` each build one `CustomDeviceActionTrial` and try what is theirs.
import type { CustomDeviceProviderKey, CustomDeviceStateValue } from '@attraccess/application-models';
import type { DeviceAction, DeviceActionOutcome, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { cutText } from '../cut-text';
import type { AuditActor } from '../../../audit/recorder/audit-event';
import { actionNeedsConfirmation } from '../../errors';
import { argumentValues, InvalidArgumentError } from '../../model/arguments';
import type { CustomDeviceAuditService } from '../custom-device-audit.service';
import { invalidDefinition, type PlaceOf, type SealedDefinition } from '../custom-device-lifecycle';
import type { StoredDevice } from '../device-store.port';
import type { CustomDeviceActionTestDto, TestCustomDeviceActionDto } from '../dto/trial.dto';
import type { ActionArguments } from '../model/action-arguments';
import type { DefinitionIssue } from '../model/definition-issue';
import { LOCK_GUARD } from '../model/description';
import { readingOf } from '../model/state-value';
import type { TrialDefinition } from './trial-definition';

export const ANSWER_WITHIN_MS = 10_000;
/** An action without a limit must not keep the request of a browser open for ever. */
const ACTION_LIMIT_SECONDS = 120;
export const MAX_TEXT = 20_000;

export const shortened = (text: string): string => (text.length > MAX_TEXT ? cutText(text, MAX_TEXT) : text);

/** What a state made of the text a device sent. */
export function readingIn(state: CustomDeviceStateValue, text: string, observedAt: string | null) {
  const freshness = observedAt === null ? 'unknown' : 'fresh';
  const reading = readingOf(state, text, { observedAt, freshness });
  return { raw: shortened(text), truncated: text.length > MAX_TEXT, reading };
}

/**
 * The arguments as the audit log may see them in a target: what was typed into a text could be a code, so only that
 * one was given is told.
 */
export function auditedTexts(action: DeviceAction, given: ActionArguments): ActionArguments {
  const texts = new Set((action.arguments ?? []).filter(({ type }) => type === 'text').map(({ key }) => key));
  return Object.fromEntries(Object.entries(given).map(([key, value]) => [key, texts.has(key) ? '…' : value]));
}

interface TriedAction {
  name: string;
  timeoutSeconds: number | null;
}

/** The devices of a kind, as far as a trial uses them. */
export interface TrialDevices<Definition> {
  record(id: string): Promise<StoredDevice<Definition> | null>;
  sealed(
    given: unknown,
    before: StoredDevice<Definition> | null,
    placeOf?: PlaceOf,
    others?: readonly DefinitionIssue[],
  ): Promise<SealedDefinition<Definition>>;
}

/** What a kind of device brings to the trial of an action. */
export interface TriedKind<
  Definition extends { type: string; actions: readonly Action[] },
  Action extends TriedAction,
> {
  key: CustomDeviceProviderKey;
  devices: TrialDevices<Definition>;
  /** The definition cut down to the action with that key; null when there is none. */
  trialOfAction(given: Record<string, unknown>, key: string): TrialDefinition | null;
  /** The action as the device page shows it (with the guard of a lock) of the one action of a cut definition. */
  describedAction(definition: Definition): DeviceAction;
  runAction(
    definition: Definition,
    action: Action,
    given: ActionArguments,
    keptSecrets: boolean,
  ): Promise<{ outcome: DeviceActionOutcome; reason?: string; data?: unknown }>;
  /** Where an action goes, for the audit log: never more than the server or the topic. */
  targetOf(definition: Definition, action: Action, given: ActionArguments): string;
}

/** Tries a definition of one kind as it stands in the form, and an action of it; audits the action. */
export class CustomDeviceActionTrial<
  Definition extends { type: string; actions: readonly Action[] },
  Action extends TriedAction,
> {
  constructor(
    private readonly kind: TriedKind<Definition, Action>,
    private readonly audit: CustomDeviceAuditService,
  ) {}

  async action(trial: TestCustomDeviceActionDto, actor: AuditActor): Promise<CustomDeviceActionTestDto> {
    const { kind } = this;
    const saved = trial.deviceId === undefined ? null : await kind.devices.record(trial.deviceId);
    const tried = kind.trialOfAction(trial.definition, trial.actionKey);
    const { definition, kept } = await sealedTrial(kind.devices, saved, tried, {
      list: 'actions',
      key: trial.actionKey,
    });
    const [action] = definition.actions;
    const described = kind.describedAction(definition);
    // The same guard as on the device page: a lock is not operated without a confirmation. A saved lock stays one,
    // whatever type the form says it has.
    const guard = described.guard ?? (saved?.definition.type === 'lock' ? { text: LOCK_GUARD } : undefined);
    if (guard && trial.confirmed !== true) throw actionNeedsConfirmation(guard);
    const given = argumentsOf(described, trial.arguments ?? {});
    const limited = { ...action, timeoutSeconds: action.timeoutSeconds ?? ACTION_LIMIT_SECONDS };
    const { outcome, reason, data } = await kind.runAction(definition, limited, given, kept.size > 0);
    await this.audit.actionTested(
      {
        kind: kind.key,
        deviceId: saved?.id ?? null,
        deviceName: trial.deviceName?.trim() || saved?.name || '',
        actionName: action.name,
        target: kind.targetOf(definition, action, auditedTexts(described, given)),
        outcome,
      },
      actor,
    );
    const text = typeof data === 'string' ? data : (JSON.stringify(data) ?? '');
    const truncated = text.length > MAX_TEXT;
    return { outcome, reason: reason ?? null, data: truncated ? shortened(text) : (data ?? null), truncated };
  }

  /** The definition with only what is tried, ready to be used. Throws the answer to the request otherwise. */
  async use(
    { deviceId }: { deviceId?: string },
    trial: TrialDefinition | null,
    tried: { list: string; key: string },
  ): Promise<SealedDefinition<Definition>> {
    if (!trial) throw noSuchPart(tried);
    const before = deviceId === undefined ? null : await this.kind.devices.record(deviceId);
    return sealedTrial(this.kind.devices, before, trial, tried);
  }
}

async function sealedTrial<Definition>(
  devices: TrialDevices<Definition>,
  before: StoredDevice<Definition> | null,
  trial: TrialDefinition | null,
  tried: { list: string; key: string },
): Promise<SealedDefinition<Definition>> {
  if (!trial) throw noSuchPart(tried);
  const sealed = await devices.sealed(trial.definition, before, trial.placeOf);
  if (sealed.issues.length > 0) throw invalidDefinition(sealed.issues);
  return sealed;
}

const noSuchPart = ({ list, key }: { list: string; key: string }) =>
  invalidDefinition([{ path: [list], message: `There is no "${key}".` }]);

function argumentsOf(action: DeviceAction, given: Record<string, unknown>): Record<string, DeviceValue> {
  try {
    return argumentValues(action, given);
  } catch (error) {
    if (!(error instanceof InvalidArgumentError)) throw error;
    throw invalidDefinition([
      { path: ['arguments', error.argument], message: error.message, messageDe: error.text.de },
    ]);
  }
}
