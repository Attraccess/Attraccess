// The test tools: they use a definition as it stands in the form, with the secrets of the saved device where the form
// has none. Nothing is stored. What both kinds do alike is here; `http-device-trial.service.ts` and
// `mqtt-device-trial.service.ts` try what is theirs.
import type { CustomDeviceProviderKey, CustomDeviceStateValue } from '@attraccess/application-models';
import type { DeviceAction, DeviceActionOutcome, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { cutText } from '../cut-text';
import type { AuditActor } from '../../../audit/recorder/audit-event';
import { actionNeedsConfirmation } from '../../errors';
import { argumentValues, InvalidArgumentError } from '../../model/arguments';
import { CustomDeviceAuditService } from '../custom-device-audit.service';
import { invalidDefinition, type CustomDeviceServiceBase, type SealedDefinition } from '../custom-device-service.base';
import type { StoredDevice } from '../device-store.port';
import type { CustomDeviceActionTestDto, TestCustomDeviceActionDto } from '../dto/trial.dto';
import type { ActionArguments } from '../model/action-arguments';
import { readingOf } from '../model/state-value';
import type { TrialDefinition } from './trial-definition';

export const ANSWER_WITHIN_MS = 10_000;
/** An action without a limit must not keep the request of a browser open for ever. */
const ACTION_LIMIT_SECONDS = 120;
export const MAX_TEXT = 20_000;

export const shortened = (text: string): string => (text.length > MAX_TEXT ? cutText(text, MAX_TEXT) : text);

interface TriedAction {
  name: string;
  timeoutSeconds: number | null;
}

// inheritance: HTTP and MQTT devices share one lifecycle (trying an action); the generic base keeps their data models apart, as the kinds differ only in their definition type.
export abstract class CustomDeviceTrialBase<
  Definition extends { actions: readonly Action[] },
  Stored extends StoredDevice<Definition>,
  Action extends TriedAction,
> {
  protected constructor(
    private readonly kind: CustomDeviceProviderKey,
    protected readonly devices: CustomDeviceServiceBase<Definition, Stored, unknown>,
    private readonly audit: CustomDeviceAuditService,
  ) {}

  /** The action as the device page shows it (with the guard of a lock) of the one action of a cut definition. */
  protected abstract describedAction(definition: Definition): DeviceAction;
  protected abstract runAction(
    definition: Definition,
    action: Action,
    given: ActionArguments,
    keptSecrets: boolean,
  ): Promise<{ outcome: DeviceActionOutcome; reason?: string; data?: unknown }>;
  /** Where an action goes, for the audit log: never more than the server or the topic. */
  protected abstract targetOf(definition: Definition, action: Action, given: ActionArguments): string;
  protected abstract trialOfAction(given: Record<string, unknown>, key: string): TrialDefinition | null;

  async action(trial: TestCustomDeviceActionDto, actor: AuditActor): Promise<CustomDeviceActionTestDto> {
    const { definition, kept } = await this.use(trial, this.trialOfAction(trial.definition, trial.actionKey), {
      list: 'actions',
      key: trial.actionKey,
    });
    const [action] = definition.actions;
    const described = this.describedAction(definition);
    // The same guard as on the device page: a lock is not operated without a confirmation.
    if (described.guard && trial.confirmed !== true) throw actionNeedsConfirmation(described.guard);
    const saved = trial.deviceId === undefined ? null : await this.devices.record(trial.deviceId);
    const given = this.argumentsOf(described, trial.arguments ?? {});
    const limited = { ...action, timeoutSeconds: action.timeoutSeconds ?? ACTION_LIMIT_SECONDS };
    const { outcome, reason, data } = await this.runAction(definition, limited, given, kept.size > 0);
    await this.audit.actionTested(
      {
        kind: this.kind,
        deviceId: saved?.id ?? null,
        deviceName: trial.deviceName?.trim() || saved?.name || '',
        actionName: action.name,
        target: this.targetOf(definition, action, given),
        outcome,
      },
      actor,
    );
    const text = typeof data === 'string' ? data : (JSON.stringify(data) ?? '');
    const truncated = text.length > MAX_TEXT;
    return { outcome, reason: reason ?? null, data: truncated ? shortened(text) : (data ?? null), truncated };
  }

  /** What a state made of the text a device sent. */
  protected readingIn(state: CustomDeviceStateValue, text: string, observedAt: string | null) {
    const freshness = observedAt === null ? 'unknown' : 'fresh';
    const reading = readingOf(state, text, { observedAt, freshness });
    return { raw: shortened(text), truncated: text.length > MAX_TEXT, reading };
  }

  /** The definition with only what is tried, ready to be used. Throws the answer to the request otherwise. */
  protected async use(
    { deviceId }: { deviceId?: string },
    trial: TrialDefinition | null,
    tried: { list: string; key: string },
  ): Promise<SealedDefinition<Definition>> {
    if (!trial) throw invalidDefinition([{ path: [tried.list], message: `There is no "${tried.key}".` }]);
    const before = deviceId === undefined ? null : await this.devices.record(deviceId);
    const sealed = await this.devices.sealed(trial.definition, before, trial.placeOf);
    if (sealed.issues.length > 0) throw invalidDefinition(sealed.issues);
    return sealed;
  }

  private argumentsOf(action: DeviceAction, given: Record<string, unknown>): Record<string, DeviceValue> {
    try {
      return argumentValues(action, given);
    } catch (error) {
      if (!(error instanceof InvalidArgumentError)) throw error;
      throw invalidDefinition([
        { path: ['arguments', error.argument], message: error.message, messageDe: error.text.de },
      ]);
    }
  }
}
