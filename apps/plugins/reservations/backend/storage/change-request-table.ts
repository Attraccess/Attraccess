import { f, table, type PluginStorageRow, type PluginStorageWhere } from '@attraccess/plugins-backend-sdk';

export const CHANGE_REQUEST_STATUSES = [
  'open',
  'approved',
  'rejected',
  /** The holder took it back. */
  'withdrawn',
  /** A newer change of the booking took its place. */
  'replaced',
  /** Nobody decided in time. */
  'expired',
  /** The booking ended, was cancelled, or the requested time lost its slot. */
  'cancelled',
] as const;
export type ChangeRequestStatus = (typeof CHANGE_REQUEST_STATUSES)[number];

/**
 * Requested new times of confirmed bookings on resources that need approval. The booking keeps its time until a manager
 * approves; while a request is `open` (and before `expiresAt`) the old and the new time are both taken for others.
 * At most one request per booking is open.
 */
export const changeRequestTable = table(
  {
    id: f.id(),
    reservationId: f.integer(),
    /** Copies of the booking's resource and holder, so the slot queries need no join. */
    resourceId: f.integer(),
    userId: f.integer(),
    startTime: f.timestamp(),
    endTime: f.timestamp(),
    bufferBeforeMinutes: f.integer().withDefault(0),
    bufferAfterMinutes: f.integer().withDefault(0),
    /** The booking's time when the change was requested. */
    oldStartTime: f.timestamp(),
    oldEndTime: f.timestamp(),
    status: f.string(),
    createdAt: f.timestamp(),
    /** An open request lapses here: the old booking or the requested time starts, or a running booking ends. */
    expiresAt: f.timestamp(),
    decidedBy: f.integer().optional(),
    decisionReason: f.text().optional(),
    decidedAt: f.timestamp().optional(),
  },
  {
    physicalName: 'reservations_change_request',
    indexes: [
      { name: 'IDX_reservations_change_request_slot', fields: ['resourceId', 'status', 'startTime', 'endTime'] },
      { name: 'IDX_reservations_change_request_booking', fields: ['reservationId', 'status'] },
      { name: 'IDX_reservations_change_request_expiry', fields: ['status', 'expiresAt'] },
    ],
  },
);

export type ChangeRequestRow = Omit<PluginStorageRow<typeof changeRequestTable>, 'status'> & {
  status: ChangeRequestStatus;
};
export type ChangeRequestWhere = PluginStorageWhere<PluginStorageRow<typeof changeRequestTable>>;
