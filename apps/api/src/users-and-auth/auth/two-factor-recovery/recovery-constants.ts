const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long an admin recovery code can be redeemed. */
export const ADMIN_CODE_TTL_MS = 30 * MINUTE_MS;
/** How long a request waits for a second administrator, and how long an approval stays valid. */
export const RECOVERY_REQUEST_TTL_MS = 24 * HOUR_MS;
export const RECOVERY_APPROVAL_TTL_MS = 24 * HOUR_MS;
/** After an admin recovery or a password reset by email, the other one is blocked for this long. */
export const RECOVERY_CHAIN_BLOCK_MS = 7 * DAY_MS;
/** How long a reader waits for the card of a card-tap identity check. */
export const IDENTITY_CHECK_WINDOW_MS = 120_000;
/** How long a passed identity check can still be used by a recovery or an approval request. */
export const IDENTITY_CHECK_VALIDITY_MS = 10 * MINUTE_MS;
