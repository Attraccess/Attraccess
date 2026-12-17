import { CC100_REQUIRED_FIRMWARE, readCc100Identity } from '../host/firmware-identity';
import { SUPPORTED_CC100_MODELS, type Cc100Model, type SupportedCc100Model } from '../../shared/cc100-variants';

export type ControllerSupportReason =
  'baseline' | 'unreadable' | 'unrecognised-model' | 'unsupported-model' | 'unsupported-firmware';

/** Whether delivery may continue on this controller and, if not, the operator message that says why. */
export type ControllerSupport =
  | { supported: true; reason: 'supported'; variant: SupportedCc100Model; firmware: typeof CC100_REQUIRED_FIRMWARE }
  | {
      supported: false;
      reason: ControllerSupportReason;
      /** The detected variant, when the device tree names a known one. */
      variant: Cc100Model | null;
      /** The firmware the controller reports, when readable. */
      firmware: string | null;
      /** Fixed text with only identity values the parser has bounded to printable ASCII. */
      message: string;
    };

const supportedList = `${SUPPORTED_CC100_MODELS.slice(0, -1).join(', ')} and ${SUPPORTED_CC100_MODELS.at(-1)}`;

export const WAGO_9402_REFUSAL =
  'WAGO 751-9402 detected. Its onboard I/O is run by a coprocessor whose interface Attraccess cannot use yet; commissioning is not supported for this model.';

export const CONTROLLER_IDENTITY_UNREADABLE =
  "The controller's model and firmware could not be read after login. Check that the controller is a WAGO CC100 and retry; if it persists, restart the controller.";

export const FIRMWARE_BASELINE_UNSUPPORTED =
  'This server is configured for a CC100 firmware baseline other than 31 (WAGO_CC100_FIRMWARE_BASELINE). Ask the administrator to set it to 31.';

export function firmwareMismatchMessage(model: Cc100Model, firmware: string | null): string {
  if (firmware === CC100_REQUIRED_FIRMWARE)
    return `This ${model} reports firmware ${CC100_REQUIRED_FIRMWARE}, but its system release does not match WAGO's firmware ${CC100_REQUIRED_FIRMWARE} image. Reinstall the controller firmware, restart it, and start a new commissioning session.`;
  return `Firmware ${firmware ?? 'unknown'} found on this ${model}; ${CC100_REQUIRED_FIRMWARE} is required. Update the controller firmware, restart it, and start a new commissioning session.`;
}

/** Classifies the framed identity read (`wagoFw31IdentityRead`) against the configured firmware baseline. */
export function controllerSupport(inspection: string, firmwareBaseline: string): ControllerSupport {
  const identity = readCc100Identity(inspection);
  switch (identity.status) {
    case 'supported':
      if (firmwareBaseline.trim() !== '31')
        return {
          supported: false,
          reason: 'baseline',
          variant: identity.model,
          firmware: identity.firmware,
          message: FIRMWARE_BASELINE_UNSUPPORTED,
        };
      return { supported: true, reason: 'supported', variant: identity.model, firmware: identity.firmware };
    case 'unreadable':
      return {
        supported: false,
        reason: 'unreadable',
        variant: null,
        firmware: null,
        message: CONTROLLER_IDENTITY_UNREADABLE,
      };
    case 'unrecognised-model':
      return {
        supported: false,
        reason: 'unrecognised-model',
        variant: null,
        firmware: null,
        message: `Controller model could not be recognised (model '${identity.deviceTreeModel ?? 'unreadable'}', compatible '${identity.compatible ?? 'unreadable'}'). Attraccess commissions WAGO CC100 ${supportedList} only.`,
      };
    case 'unsupported-model':
      return {
        supported: false,
        reason: 'unsupported-model',
        variant: identity.model,
        firmware: identity.firmware,
        message:
          identity.model === '751-9402'
            ? WAGO_9402_REFUSAL
            : `Controller model ${identity.model} is not supported. Attraccess commissions WAGO CC100 ${supportedList} only.`,
      };
    case 'unsupported-firmware':
      return {
        supported: false,
        reason: 'unsupported-firmware',
        variant: identity.model,
        firmware: identity.firmware,
        message: firmwareMismatchMessage(identity.model, identity.firmware),
      };
  }
}
