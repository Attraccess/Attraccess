import { FIRMWARE_BASELINE_UNSUPPORTED, WAGO_9402_REFUSAL } from './controller-support';

/** The next step after an identity refusal: delivery stopped before anything on the controller changed. */
export const IDENTITY_REFUSAL_NEXT_STEP =
  'Nothing was changed on the controller. Start a new commissioning session once this is resolved.';

/**
 * The refusals of the controller's identity (every `controllerSupport` refusal except an unreadable identity, and a
 * model the bundled runtime does not list). Retrying the same session cannot pass them: the controller or the server
 * must change first.
 */
const IDENTITY_REFUSALS: readonly (string | RegExp)[] = [
  WAGO_9402_REFUSAL,
  FIRMWARE_BASELINE_UNSUPPORTED,
  /^Firmware .+ found on this \S+; .+ is required\. Update the controller firmware/,
  /^This \S+ reports firmware .+, but its system release does not match /,
  /^Controller model could not be recognised /,
  /^Controller model \S+ is not supported\. /,
  /^The bundled CC100 runtime does not support the /,
];

/** Whether a delivery failure reason is an identity refusal that a retry of the same session cannot pass. */
export function isIdentityRefusal(failureReason: string | null | undefined): boolean {
  if (!failureReason) return false;
  return IDENTITY_REFUSALS.some((refusal) =>
    typeof refusal === 'string' ? refusal === failureReason : refusal.test(failureReason),
  );
}
