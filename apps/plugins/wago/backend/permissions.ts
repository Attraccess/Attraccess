/**
 * The only permission of the WAGO plugin (ATT-1444): every REST route and every live-update channel requires it.
 * `system.settings.manage` alone grants no WAGO access.
 */
export const WAGO_PERMISSION = 'resources.update';
