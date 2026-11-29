/**
 * Schema version 1 of the SCADA feed as released: every metric (scope, name, Sparkplug type) and every enum value
 * SCADA projects may compare against. Written by hand and never regenerated: `jest -u` cannot remove a line from it.
 * Add to it when the catalogue gains a metric; a line may only go away with a new schema version.
 */
export const FROZEN_V1_METRICS = [
  'node bdSeq Int64',
  'node Node Control/Rebirth Boolean',
  'node Info/Version String',
  'node Info/SchemaVersion Int32',
  'node Info/InstanceUrl String',
  'node Stats/Resources Int32',
  'node Stats/ResourcesInUse Int32',
  'node Stats/ActiveSessions Int32',
  'node Stats/ReadersOnline Int32',
  'node Release/GrantedCount UInt64',
  'node Release/DeniedCount UInt64',
  'resource Info/Name String',
  'resource Info/Id Int64',
  'resource State/Status String',
  'resource State/StatusCode Int32',
  'resource State/InUse Boolean',
  'resource State/OutOfOrder Boolean',
  'resource State/InMaintenance Boolean',
  'resource State/Operating Boolean',
  'resource Health/Reason String',
  'resource Session/Active Boolean',
  'resource Session/ActiveCount Int32',
  'resource Session/Id Int64',
  'resource Session/StartedAt DateTime',
  'resource Session/ProjectId Int64',
  'resource Session/ProjectName String',
  'resource Session/Supervised Boolean',
  'resource Session/User String',
  'resource LastSession/Id Int64',
  'resource LastSession/EndedAt DateTime',
  'resource LastSession/DurationSeconds Int64',
  'resource LastSession/ProjectId Int64',
  'resource LastSession/ProjectName String',
  'resource LastSession/EndReason String',
  'resource LastSession/User String',
  'resource Release/LastDecision String',
  'resource Release/LastReason String',
  'resource Release/LastAt DateTime',
  'resource Release/LastUser String',
  'resource Release/GrantedCount UInt64',
  'resource Release/DeniedCount UInt64',
  'resource Release/Denied/NoIntroductionCount UInt64',
  'resource Release/Denied/RetrainingRequiredCount UInt64',
  'resource Release/Denied/MaintenanceCount UInt64',
  'resource Release/Denied/OutOfOrderCount UInt64',
  'resource Release/Denied/InUseCount UInt64',
  'resource Release/Denied/NotPermittedCount UInt64',
  'resource Release/Denied/PluginBlockedCount UInt64',
  'resource Release/Denied/UnknownCardCount UInt64',
  'resource Release/Denied/OtherCount UInt64',
  'resource Meter/<meterId>/Name String',
  'resource Meter/<meterId>/Value Double',
  'resource Meter/<meterId>/ObservedAt DateTime',
  'resource Meter/<meterId>/SessionConsumption Double',
  'resource LastSession/Meter/<meterId>/Consumption Double',
  'resource Maintenance/Active Boolean',
  'resource Maintenance/Reason String',
  'resource Maintenance/Since DateTime',
  'resource Maintenance/Due Boolean',
  'resource Maintenance/OpenRequests Int32',
  'resource Readers/Total Int32',
  'resource Readers/Online Int32',
  'reader Info/Name String',
  'reader Online Boolean',
  'reader LastConnection DateTime',
  'reader FirmwareVersion String',
];

/** `State/Status` and `State/StatusCode`. */
export const FROZEN_V1_RESOURCE_STATUS_CODES = { free: 0, in_use: 1, out_of_order: 2, maintenance: 3 };

/** `Release/LastReason`, and the `Release/Denied/<Reason>Count` metrics. */
export const FROZEN_V1_RELEASE_DENIAL_REASONS = [
  'no_introduction',
  'retraining_required',
  'maintenance',
  'out_of_order',
  'in_use',
  'not_permitted',
  'plugin_blocked',
  'unknown_card',
  'other',
];

/** `Release/LastDecision`. */
export const FROZEN_V1_RELEASE_OUTCOMES = ['granted', 'denied'];

/** `LastSession/EndReason`. */
export const FROZEN_V1_END_REASONS = ['user', 'supervisor', 'admin', 'takeover', 'auto_end', 'flow'];
