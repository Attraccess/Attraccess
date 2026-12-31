import type { EndedDespiteDevice } from '@attraccess/application-models';
import type { ReaderSessionCost } from './handlers/billing/reader-cost.service';
// Firmware update related types
export { AttractapEvent, AttractapEventType, AttractapMessage } from './websocket-socket-state';
export {
  FormFieldAnswerValue,
  ResourceUsageFormCancelPayload,
  ResourceUsageFormFieldPayload,
  ResourceUsageFormFieldsPayload,
  ResourceUsageFormGetFieldsPayload,
  ResourceUsageFormMetaPayload,
  ResourceUsageFormPageResultPayload,
  ResourceUsageFormRequestPayload,
  ResourceUsageFormSubmitPagePayload,
} from './websocket-socket-state';
export {
  FirmwareRequestChunkPayload,
  FirmwareUpdateResponse,
  FirmwareUpdateStartPayload,
  ReaderCoredumpBeginPayload,
  ReaderCoredumpChunkPayload,
  ReaderCoredumpCompletePayload,
  ReaderCrashReportPayload,
  ResourceThumbnailDescriptorPayload,
} from './websocket-reader-payloads';
export {
  AuthenticatedWebSocket,
  CardDetection,
  forgetReaderFormState,
  queuedSendBytes,
} from './websocket-socket-state';

export interface ResourceUsageStatsPayload {
  resourceId: number;
  usage: {
    id: number;
    operatingDurationMs: number | null;
    isOperating: boolean | null;
    meters: {
      id: number;
      /** Meter name and rate captured at session start. */
      name: string;
      /** Both left out while billing is hidden: the reader then shows no rate. */
      creditsPerUnit?: number;
      formattedRate?: string;
      /** Decimal quantities stay strings to preserve their full precision. */
      value: string | null;
    }[];
    /** Only for a reader with capabilities.billing, on a licensed server, when the session costs something. */
    cost?: ReaderSessionCost;
  } | null;
}

/** Additive stop reply; requestId is copied by the reply helper. */
export interface StopResourceUsageSessionPayload {
  success: true;
  requestId?: number;
  durationSeconds?: number;
  endedOwnSession: boolean;
  billingSummary?: { amount: number; total: string };
  /** Only when the stop carried `maintenanceRequest`: whether the request was filed. */
  maintenanceRequestFiled?: boolean;
  /** Only when the session ended although its device did not do its part: the machine may still be on. */
  endedDespite?: EndedDespiteDevice;
}
