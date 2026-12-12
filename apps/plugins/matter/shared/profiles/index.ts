// The Matter device-type manifest (ATT-1009, ATT-1548): typed configuration data the backend, the plugin frontend and
// the "Matter control" flow node share. Plain data and pure functions, no dependencies.
export * from './capability-state';
export * from './catalogue';
export * from './clusters';
export * from './color-light';
export * from './commands';
export * from './controls';
export * from './converters';
export * from './environment';
export * from './lock';
export * from './lock-events';
export * from './node';
export * from './power';
export * from './safety';
export * from './tested';
export * from './types';
export * from './units';
export * from './valve-fan';
export * from './flow-schema';
export * from './value-text';
export { localized, profileLabel, PROFILE_LABELS, type LabelLanguage } from './labels';
