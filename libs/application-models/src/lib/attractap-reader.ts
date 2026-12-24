import type { FailedSessionEndAction } from './failed-session-end';
import type { AutoIntroductionTarget, SupervisionMode } from './resource-supervision';
import type { DocumentationType } from './documentation-type';
import type { ResourceType } from './resource-type';

/** `revoked` also covers a record that has no credential yet. */
export type AttractapPairingState = 'paired' | 'revoked';

/** Firmware build profile a reader reports: plain, release secure or the lab's development-mode secure build. */
export const ATTRACTAP_FIRMWARE_PROFILES = ['plain', 'secure', 'secure-lab'] as const;
export type AttractapFirmwareProfile = (typeof ATTRACTAP_FIRMWARE_PROFILES)[number];

/**
 * Problem codes of a reader security check: why the reader's build or session cannot be secured, then what in its
 * eFuse report does not match the release secure profile. Stored in `securityReportProblems`.
 */
export const ATTRACTAP_SECURITY_PROBLEMS = [
  // The reader's build and session
  'firmware-info-missing',
  'profile-not-secure',
  'not-release-build',
  'demo-or-debug-variant',
  // The eFuse report
  'secure-boot-disabled',
  'key0-purpose',
  'key1-purpose',
  'digest0-not-recorded',
  'digest0-mismatch',
  'digest1-not-recorded',
  'digest1-mismatch',
  'signing-key-revoked',
  'slot2-not-revoked',
  'flash-encryption-not-release',
  'flash-encryption-not-final',
  'manual-encrypt-enabled',
  'key2-not-xts',
  'key4-not-nvs-hmac',
  'rd-dis-incomplete',
  'rd-dis-writable',
  'jtag-enabled',
  'rom-download-open',
  'secure-version-below-floor',
] as const;
export type AttractapSecurityProblem = (typeof ATTRACTAP_SECURITY_PROBLEMS)[number];

/** What the reader firmware can do, as reported by the reader. */
export interface AttractapReaderCapabilities {
  /** False for the Attractap BLE Bridge: no NFC reader, no resources or cards, only plugin Bluetooth traffic. */
  nfc: boolean;
  resourceSelection: boolean;
  resourceActionSelection: boolean;
  cardEnrollment: boolean;
  hasLeds: boolean;
  cardRelay: boolean;
  /** Reader UI capabilities; null means schema version 0 (no plugin UI). */
  ui: Record<string, unknown> | null;
  resetReason: string | null;
}

export interface AttractapFirmwareInfo {
  name: string | null;
  variant: string | null;
  version: string | null;
  capabilities: AttractapReaderCapabilities;
}

/** A resource as it is linked to a reader: the resource's own columns, without its relations. */
export interface AttractapLinkedResource {
  id: number;
  name: string;
  type: ResourceType;
  separateUnlockAndUnlatch: boolean | null;
  accessOnly: boolean;
  description: string | null;
  imageFilename: string | null;
  documentationType: DocumentationType | null;
  documentationMarkdown: string | null;
  documentationUrl: string | null;
  metadata: Record<string, unknown> | null;
  allowTakeOver: boolean;
  askMaintenanceCheckOnSessionEnd: boolean;
  failedSessionEndAction: FailedSessionEndAction;
  maxParallelSessions: number;
  /** Longest a session may run, in minutes; null means no limit. Machines only. */
  maxSessionDurationMinutes: number | null;
  /** Whether a start has to state how long the machine will be used. Machines only. */
  requireSessionDurationEstimate: boolean;
  /** The estimate for starts that cannot ask, when one is required and there is no maximum; null means 60. */
  defaultSessionDurationEstimateMinutes: number | null;
  retrainingMaxAgeDays: number | null;
  retrainingMaxInactivityDays: number | null;
  retrainingBlocksAccess: boolean;
  supervisionMode: SupervisionMode;
  supervisedUsagesUntilIntroduction: number | null;
  autoIntroductionTarget: AutoIntroductionTarget | null;
  autoIntroductionGroupId: number | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

/** An Attractap reader. */
export interface AttractapReader {
  id: number;
  name: string;
  pairingState: AttractapPairingState;
  credentialFingerprint: string | null;
  secureBootDigest0: string | null;
  secureBootDigest1: string | null;
  secureBootSignerDigest: string | null;
  pairedAt: Date | null;
  certificateNotAfter: Date | null;
  certificateSerial: string | null;
  /** The server checked the reader's eFuse report against the secure profile (never the reader's own claim). */
  secured: boolean;
  securedAt: Date | null;
  /** Profile the reader reported in its firmware info; a claim, not attestation. */
  firmwareProfile: AttractapFirmwareProfile | null;
  /** The app's secure_version as the reader reported it. */
  secureVersion: number | null;
  /** The eFuse SECURE_VERSION from the reader's last eFuse report. */
  efuseSecureVersion: number | null;
  securityReportCheckedAt: Date | null;
  /** Problem codes of the last eFuse report check; empty when it passed, null when none was received. */
  securityReportProblems: AttractapSecurityProblem[] | null;
  /** Present only when the read asked for the linked resources. */
  resources?: AttractapLinkedResource[];
  lastConnection: Date;
  firstConnection: Date;
  ledBrightness: number;
  /** Whether backend plugins with the BLE_TRANSPORT permission may use this reader's Bluetooth radio. */
  allowPluginBle: boolean;
  firmware: AttractapFirmwareInfo;
}

/** The security columns the server writes on its own (firmware info, eFuse report); never part of an edit. */
export interface AttractapReaderSecurityPatch {
  secured?: boolean;
  securedAt?: Date | null;
  firmwareProfile?: AttractapFirmwareProfile | null;
  secureVersion?: number | null;
  efuseSecureVersion?: number | null;
  securityReportCheckedAt?: Date | null;
  securityReportProblems?: AttractapSecurityProblem[] | null;
  /** Written by the secure conversion before it asks the reader to burn them (ATT-1208), never by an edit. */
  secureBootDigest0?: string | null;
  secureBootDigest1?: string | null;
  secureBootSignerDigest?: string | null;
}

/** A reader's security columns and recorded Secure Boot digests: what the security checks compare with. */
export type AttractapReaderSecurity = Pick<
  AttractapReader,
  | 'id'
  | 'secureBootDigest0'
  | 'secureBootDigest1'
  | 'secured'
  | 'securedAt'
  | 'firmwareProfile'
  | 'secureVersion'
  | 'efuseSecureVersion'
  | 'securityReportCheckedAt'
  | 'securityReportProblems'
>;

/** A reader read together with its linked resources. */
export type AttractapReaderWithResources = AttractapReader & { resources: AttractapLinkedResource[] };

/** The credential columns of a reader row, so a pairing can be undone. */
export interface AttractapCredentialSnapshot {
  pairingState: AttractapPairingState;
  credentialFingerprint: string | null;
  pairedAt: Date | null;
  certificateNotAfter: Date | null;
  certificateSerial: string | null;
}

/** The reader fields an administrator or the reader itself may change; credentials are never part of it. */
export interface AttractapReaderEdit {
  name?: string;
  ledBrightness?: number;
  allowPluginBle?: boolean;
  firmware?: AttractapFirmwareInfo;
  /** Replaces the linked resources. */
  resourceIds?: number[];
}

/** Narrowing for reader lists. */
export interface AttractapReaderFilter {
  /** Only readers linked to this resource. */
  resourceId?: number;
  /** Only readers linked to any resource of this group. */
  resourceGroupId?: number;
  /** Only readers whose pairing state is paired (true) or is not paired (false). */
  paired?: boolean;
  /** Load the linked resources. */
  withResources?: boolean;
}

export type AttractapCredentialEventState = 'paired' | 'revoked' | 'replaced';

/** Append-only credential history entry. */
export interface AttractapCredentialEventRecord {
  id: number;
  readerId: number;
  readerName: string;
  keyFingerprint: string;
  certificateSerial: string | null;
  state: AttractapCredentialEventState;
  actorId: number | null;
  createdAt: Date;
}
