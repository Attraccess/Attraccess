import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { wagoTables } from './tables';
import type { TypedRow, TypedTableApi } from './typed';

export type WagoTrustState = 'untrusted' | 'claimed';

export type WagoConfigurationRevisionState = 'pending' | 'published' | 'applied' | 'rejected';

/** `completed` is a finished setup. Rows of releases before storage version 5 are converted at startup. */
export type WagoCommissioningState = 'running' | 'failed' | 'stopped' | 'completed';

/** `root-key` is usable access; `hardening` is a setup that is closing the other ways in. Older values are old access. */
export type WagoManagedAccessState = 'hardening' | 'root-key' | 'managed' | 'retiring' | 'retired';

type Tables = typeof wagoTables;

/** Closed vocabularies of string columns, per table. */
interface Vocabulary {
  controllers: { trustState: WagoTrustState };
  configurationRevisions: { state: WagoConfigurationRevisionState };
  commissioningSessions: { state: WagoCommissioningState };
  managedAccess: { state: WagoManagedAccessState };
  controllerChanges: { kind: 'update' | 'connection'; state: 'running' | 'failed' };
}

type VocabularyOf<K extends keyof Tables> = K extends keyof Vocabulary ? Vocabulary[K] : object;

/** The record port of every WAGO table. */
export type WagoStorage = { readonly [K in keyof Tables]: TypedTableApi<Tables[K], VocabularyOf<K>> };

type RowOf<K extends keyof Tables> = TypedRow<Tables[K], VocabularyOf<K>>;

export type WagoControllerRow = RowOf<'controllers'>;
export type WagoSettingsRow = RowOf<'settings'>;
export type WagoEnrollmentRow = RowOf<'enrollments'>;
export type WagoConfigurationDraftRow = RowOf<'configurationDrafts'>;
export type WagoConfigurationRevisionRow = RowOf<'configurationRevisions'>;
export type WagoCommissioningSessionRow = RowOf<'commissioningSessions'>;
export type WagoManagedAccessRow = RowOf<'managedAccess'>;
export type WagoControllerChangeRow = RowOf<'controllerChanges'>;
export type WagoDeviceOperationRow = RowOf<'deviceOperations'>;
export type WagoMqttCredentialRetirementRow = RowOf<'mqttCredentialRetirements'>;

/** Context members the storage accessor needs; test doubles pass an in-memory `storage`. */
export type WagoStorageHost = Pick<PluginContext, 'storage'>;
