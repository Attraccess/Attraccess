import type { UserSummary } from './user-summary';
import type { ProjectSwitchCharging } from './project-switch-charging';
import { BillingTransactionStatus } from './billing-transaction';

/**
 * Neutral billing records. They carry exactly the fields the HTTP API, live notifications and receipts expose, so
 * adapters map storage rows to them and application code never sees an ORM entity. Nullable columns are optional
 * as well: a freshly inserted row only carries what was written.
 */

/** One person's share of a segment of a machine that several people used at once. */
export interface BillingAllocationSegmentRecord {
  startedAt: string;
  endedAt: string;
  participants: number;
  /** Total of the whole segment in meter units, or milliseconds for running time. */
  totalQuantity: string;
  totalCredits: number;
  /** This person's share of the quantity and the whole credits charged for it. */
  shareQuantity: string;
  shareCredits: number;
}

export interface BillingAllocationRecord {
  kind: 'meter' | 'operating-time';
  segments: BillingAllocationSegmentRecord[];
  /** The share is not known yet: a segment the person was in has no closing reading. */
  pending?: boolean;
}

export interface BillingTransactionItemRecord {
  id: number;
  billingTransactionId: number;
  name: string;
  description: string | null;
  externalReference: string | null;
  unitPrice: number;
  quantity: number;
  durationMs: number | null;
  meterQuantity: string | null;
  meterCreditsPerUnit: number | null;
  allocation: BillingAllocationRecord | null;
}

/** What a billing event says in addition when the charged usage is one part of a session whose project was switched. */
export interface SwitchedSessionCharge {
  /** A later part follows: the charged part ended at a project switch, not with the session. */
  continues: boolean;
  /** The owner's completed charges (bills and meter corrections) of this part and all parts before it. */
  sessionAmount: number;
  resourceName: string;
}

/**
 * What the running part of a switched session is billed with, as far as only the server knows it. Its minutes are the
 * started minutes from `roundingStartTime` to its end, less those from `roundingStartTime` to its start.
 */
export interface RunningPartBilling {
  /** The fee per use this part pays: 0 when the session paid it already. */
  flatCredits: number;
  roundingStartTime: Date;
  /** What the earlier parts of the same rounding charged, before the billing factor, which is rounded with them. */
  priorCredits: number;
}

export interface BillingTransactionRecord {
  id: number;
  userId: number;
  createdAt: Date;
  updatedAt: Date;
  amount: number;
  initiatorId?: number | null;
  resourceUsageId?: number | null;
  refundOfId?: number | null;
  correctionOfId?: number | null;
  externalReference?: string | null;
  status: BillingTransactionStatus;
  items?: BillingTransactionItemRecord[];
  /** Only on live events of a switched session's charges; never stored. */
  switchedSession?: SwitchedSessionCharge;
}

/** The user who initiated a transaction: the shared user summary (ATT-1449). */
export type BillingUserSummary = UserSummary;

/** The serialized fields of a resource usage or resource owned by the resources area, passed through as shown. */
export interface BillingSerializedRecord {
  id: number;
  [field: string]: unknown;
}

/** A transaction with the relations the history and detail views show. */
export interface BillingTransactionDetail extends BillingTransactionRecord {
  initiator?: BillingUserSummary | null;
  resourceUsage?: (BillingSerializedRecord & { resource?: BillingSerializedRecord | null }) | null;
  refundOf?: BillingTransactionRecord | null;
  /** Only on the single transaction the API returns; never stored. */
  refundableAmount?: number;
}

export interface BillingTransactionPage {
  data: BillingTransactionDetail[];
  total: number;
  page: number;
  limit: number;
}

export interface ResourceBillingConfigurationRecord {
  id: number;
  createdAt: Date;
  updatedAt: Date;
  resourceId: number;
  creditsPerUsage: number;
  creditsPerMinute: number;
  creditsPerOperatingMinute: number;
  projectSwitchCharging: ProjectSwitchCharging;
}

/** What a usage receipt mail is built from. */
export interface UsageReceiptSource {
  transaction: BillingTransactionRecord;
  recipient: {
    id: number;
    username: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    locale: string;
    /** The date and time formatting locale the person chose; null follows the email language. */
    dateTimeLocale?: string | null;
    creditBalance: number;
  } | null;
  usage: {
    startTime: Date;
    endTime: Date | null;
    billingFactor: number | null;
    resource: { id: number; name: string };
    /** The project the part was charged to; null without one or after the project was deleted. */
    project: { name: string } | null;
  } | null;
}
