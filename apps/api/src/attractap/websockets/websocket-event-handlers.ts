import type { AttractapService } from '../attractap.service';
import type { AttractapBillingHandler } from './handlers/billing/billing.handler';
import type { CardConversationFailure, CardConversationService } from './card-conversation.service';
import type { CardDetectedRouter } from './card-detected.router';
import type { AttractapCardHandler } from './handlers/card/card.handler';
import type { AttractapCrashReportHandler } from './handlers/crash-report/crash-report.handler';
import type { AttractapFirmwareHandler } from './handlers/firmware/firmware.handler';
import type { AttractapFormsHandler } from './handlers/forms/forms.handler';
import type { AttractapIntroductionHandlers } from './handlers/introductions/introduction.handlers';
import type { AttractapMaintenanceRequestHandler } from './handlers/maintenance/maintenance-request.handler';
import type { AttractapMaintenanceHandler } from './handlers/maintenance/maintenance.handler';
import type { AttractapMassIntroductionHandler } from './handlers/mass-introduction/mass-introduction.handler';
import type { AttractapProjectSwitchHandler } from './handlers/session/project-switch.handler';
import type { AttractapProjectsHandler } from './handlers/projects/projects.handler';
import type { ResourceListService } from './handlers/resource-list/resource-list.service';
import type { AttractapSessionHandler } from './handlers/session/session.handler';
import type { AttractapSupervisionHandler } from './handlers/supervision/supervision.handler';
import type { AttractapUiHandler } from './handlers/ui/ui.handler';
import type { ReaderBleDriver } from './handlers/ble/reader-ble.driver';
import { AttractapEventType, type AttractapEvent, type AuthenticatedWebSocket } from './websocket.types';

export type AttractapEventHandler = (socket: AuthenticatedWebSocket, eventData: AttractapEvent['data']) => unknown;

/** The gateway members the dispatch table reads. They are injected after construction, so read lazily. */
export interface EventHandlerDeps {
  attractapService: AttractapService;
  firmwareHandler: AttractapFirmwareHandler;
  crashReportHandler: AttractapCrashReportHandler;
  cardHandler: AttractapCardHandler;
  formsHandler: AttractapFormsHandler;
  sessionHandler: AttractapSessionHandler;
  projectSwitchHandler: AttractapProjectSwitchHandler;
  maintenanceRequestHandler: AttractapMaintenanceRequestHandler;
  maintenanceHandler: AttractapMaintenanceHandler;
  introductionHandlers: AttractapIntroductionHandlers;
  billingHandler: AttractapBillingHandler;
  projectsHandler: AttractapProjectsHandler;
  supervisionHandler: AttractapSupervisionHandler;
  massIntroductionHandler: AttractapMassIntroductionHandler;
  resourceListService: ResourceListService;
  uiHandler: AttractapUiHandler;
  cardConversations: CardConversationService;
  cardDetectedRouter: CardDetectedRouter;
  readerBleDriver: ReaderBleDriver;
  /** Tells a reader on firmware before 2.0.0 that the server offers it no card functions. */
  requireFirmwareUpdate(
    socket: AuthenticatedWebSocket,
    replyType: AttractapEventType,
    extra?: Record<string, unknown>,
  ): Promise<void>;
  onReaderSessionEnded(socket: AuthenticatedWebSocket, reason?: CardConversationFailure): void;
  rejectServerEvent(socket: AuthenticatedWebSocket, eventData: AttractapEvent['data']): never;
}

/** Typed `Record<AttractapEventType, ...>`: every event type must be listed here. */
export function buildEventHandlers(d: EventHandlerDeps): Record<AttractapEventType, AttractapEventHandler> {
  return {
    [AttractapEventType.READER_FIRMWARE_INFO]: (socket, eventData) => {
      // The reader is back on this connection: plugin BLE work on an older, half-open one of it is gone.
      d.readerBleDriver.readerConnected(socket);
      const handled = d.firmwareHandler.handleFirmwareInfo(socket, eventData);
      // capabilities.ble is stored before the handler's first await: the watch set goes to the new connection now.
      d.readerBleDriver.readerAnnounced(socket);
      // So is capabilities.maintenance: the list sent at sign-in came before it and lacks the maintenance data.
      if (socket.state.maintenance) void d.resourceListService.sendResourceListToSocket(socket).catch(() => undefined);
      return handled;
    },
    [AttractapEventType.READER_CRASH_REPORT]: (socket, eventData) =>
      d.crashReportHandler.handleCrashReport(socket, eventData),
    [AttractapEventType.READER_COREDUMP_BEGIN]: (socket, eventData) =>
      d.crashReportHandler.handleCoredumpBegin(socket, eventData),
    [AttractapEventType.READER_COREDUMP_CHUNK]: (socket, eventData) =>
      d.crashReportHandler.handleCoredumpChunk(socket, eventData),
    [AttractapEventType.READER_COREDUMP_COMPLETE]: (socket, eventData) =>
      d.crashReportHandler.handleCoredumpComplete(socket, eventData),
    // Card relay (ATT-1145): the reader announces a card and relays APDUs; the server runs the card crypto.
    [AttractapEventType.CARD_DETECTED]: (socket, eventData) => d.cardDetectedRouter.route(socket, eventData),
    [AttractapEventType.CARD_APDU_RESPONSE]: (socket, eventData) =>
      d.cardConversations.handleResponse(socket, eventData.payload),
    [AttractapEventType.CARD_REMOVED]: (socket, eventData) =>
      d.cardConversations.handleRemoved(socket, eventData.payload),
    [AttractapEventType.READER_SESSION_ENDED]: (socket) => d.onReaderSessionEnded(socket),
    [AttractapEventType.CARD_APDU]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.CARD_CONVERSATION_END]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    // Firmware < 2.0.0 asked the server for card keys and reported its own card checks. Neither is
    // possible any more: tell the reader to update instead of failing the connection.
    [AttractapEventType.REQUEST_CARD_AUTHENTICATION_DATA]: (socket) =>
      d.requireFirmwareUpdate(socket, AttractapEventType.CARD_AUTHENTICATION_DATA),
    [AttractapEventType.SUPERVISION_REQUEST]: (socket, eventData) =>
      d.supervisionHandler.handleSupervisionRequest(socket, eventData),
    [AttractapEventType.REQUEST_SUPERVISOR_CARD_AUTHENTICATION_DATA]: (socket) =>
      d.requireFirmwareUpdate(socket, AttractapEventType.SUPERVISOR_CARD_AUTHENTICATION_DATA),
    [AttractapEventType.SUPERVISOR_CARD_AUTH_CONFIRMED]: (socket) =>
      d.requireFirmwareUpdate(socket, AttractapEventType.SUPERVISION_RESOLVED, { success: false }),
    [AttractapEventType.SUPERVISION_CANCEL]: (socket) => d.supervisionHandler.handleSupervisionCancel(socket),
    [AttractapEventType.REQUEST_MASS_INTRODUCTION_CARD_AUTHENTICATION_DATA]: (socket) =>
      d.requireFirmwareUpdate(socket, AttractapEventType.MASS_INTRODUCTION_CARD_AUTHENTICATION_DATA),
    [AttractapEventType.MASS_INTRODUCTION_CARD_AUTH_CONFIRMED]: (socket) =>
      d.requireFirmwareUpdate(socket, AttractapEventType.MASS_INTRODUCTION_RESULT, { success: false }),
    [AttractapEventType.MASS_INTRODUCTION_CANCEL]: (socket, eventData) =>
      d.massIntroductionHandler.handleCancel(socket, eventData),
    [AttractapEventType.START_RESOURCE_USAGE_SESSION]: (socket, eventData) =>
      d.sessionHandler.handleStartResourceUsageSession(socket, eventData),
    [AttractapEventType.STOP_RESOURCE_USAGE_SESSION]: (socket, eventData) =>
      d.sessionHandler.handleStopResourceUsageSession(socket, eventData),
    [AttractapEventType.SWITCH_SESSION_PROJECT]: (socket, eventData) =>
      d.projectSwitchHandler.handleSwitchSessionProject(socket, eventData),
    [AttractapEventType.EXTEND_RESOURCE_USAGE_SESSION]: (socket, eventData) =>
      d.sessionHandler.handleExtendResourceUsageSession(socket, eventData),
    [AttractapEventType.RESOURCE_USAGE_STATS]: (socket, eventData) =>
      d.sessionHandler.handleResourceUsageStats(socket, eventData),
    [AttractapEventType.LOCK_DOOR]: (socket, eventData) => d.sessionHandler.handleLockDoor(socket, eventData),
    [AttractapEventType.UNLOCK_DOOR]: (socket, eventData) => d.sessionHandler.handleUnlockDoor(socket, eventData),
    [AttractapEventType.UNLATCH_DOOR]: (socket, eventData) => d.sessionHandler.handleUnlatchDoor(socket, eventData),
    [AttractapEventType.TRIGGER_FLOW_BUTTON]: (socket, eventData) =>
      d.sessionHandler.handleTriggerFlowButton(socket, eventData),
    [AttractapEventType.CREATE_MAINTENANCE_REQUEST]: (socket, eventData) =>
      d.maintenanceRequestHandler.handleCreateMaintenanceRequest(socket, eventData),
    [AttractapEventType.MAINTENANCE_DETAILS]: (socket, eventData) =>
      d.maintenanceHandler.handleDetails(socket, eventData),
    [AttractapEventType.START_MAINTENANCE]: (socket, eventData) => d.maintenanceHandler.handleStart(socket, eventData),
    [AttractapEventType.FINISH_MAINTENANCE]: (socket, eventData) =>
      d.maintenanceHandler.handleFinish(socket, eventData),
    [AttractapEventType.MAINTENANCE_REPORTS]: (socket, eventData) =>
      d.maintenanceHandler.handleReports(socket, eventData),
    [AttractapEventType.MAINTENANCE_REPORT]: (socket, eventData) =>
      d.maintenanceHandler.handleReport(socket, eventData),
    [AttractapEventType.DISMISS_MAINTENANCE_REPORT]: (socket, eventData) =>
      d.maintenanceHandler.handleDismissReport(socket, eventData),
    [AttractapEventType.CLEAR_RESOURCE_FAULT]: (socket, eventData) =>
      d.maintenanceHandler.handleClearFault(socket, eventData),
    [AttractapEventType.GET_DOCUMENTATION]: (socket, eventData) =>
      d.introductionHandlers.documentation.handleGetDocumentation(socket, eventData),
    [AttractapEventType.GET_DOCUMENTATION_IMAGE]: (socket, eventData) =>
      d.introductionHandlers.documentation.handleGetDocumentationImage(socket, eventData),
    [AttractapEventType.GET_RESOURCE_IMAGE]: (socket, eventData) =>
      d.introductionHandlers.resourceImage.handleGetResourceImage(socket, eventData),
    [AttractapEventType.CONTACT_MACHINE_MANAGER]: (socket, eventData) =>
      d.introductionHandlers.machineHelp.handleContactManager(socket, eventData),
    [AttractapEventType.REQUEST_INTRODUCTION]: (socket, eventData) =>
      d.introductionHandlers.request.handleRequestIntroduction(socket, eventData),
    [AttractapEventType.CONFIRM_INTRODUCTION_GRANT]: (socket, eventData) =>
      d.introductionHandlers.grant.handleConfirm(socket, eventData),
    [AttractapEventType.START_MASS_INTRODUCTION]: (socket, eventData) =>
      d.introductionHandlers.massStart.handleStart(socket, eventData),
    [AttractapEventType.MASS_INTRODUCTION_FINISH]: (socket, eventData) =>
      d.massIntroductionHandler.handleFinish(socket, eventData),
    [AttractapEventType.BILLING_REQUEST_TOPUP]: (socket, eventData) =>
      d.billingHandler.handleBillingRequestTopup(socket, eventData),
    [AttractapEventType.BILLING_GET_BALANCE]: (socket, eventData) =>
      d.billingHandler.handleGetBalance(socket, eventData),
    [AttractapEventType.BILLING_GET_PRICES]: (socket, eventData) => d.billingHandler.handleGetPrices(socket, eventData),
    [AttractapEventType.BILLING_TOPUP_START]: (socket, eventData) =>
      d.billingHandler.handleStartTopUp(socket, eventData),
    [AttractapEventType.BILLING_TOPUP_RESULT]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.FIRMWARE_REQUEST_CHUNK]: (socket, eventData) =>
      d.firmwareHandler.handleFirmwareChunkRequest(socket, eventData),
    [AttractapEventType.ENROLL_NEW_CARD_REQUEST_NFC_KEY]: (socket) =>
      d.requireFirmwareUpdate(socket, AttractapEventType.ENROLL_NEW_CARD_REQUEST_NFC_KEY),
    [AttractapEventType.ENROLL_NEW_CARD]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.ENROLL_NEW_CARD_CANCEL]: (socket) => d.cardHandler.onEnrollNewCardCancel(socket),
    [AttractapEventType.RESET_NFC_CARD]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.RESET_NFC_CARD_CANCEL]: (socket) => d.cardHandler.onResetNfcCardCancel(socket),
    [AttractapEventType.PROJECTS_OF_USER]: (socket, eventData) =>
      d.projectsHandler.handleProjectsOfUserRequest(socket, eventData),
    [AttractapEventType.RESOURCE_USAGE_FORM_GET_FIELDS]: (socket, eventData) =>
      d.formsHandler.handleResourceUsageFormGetFields(socket, eventData),
    [AttractapEventType.RESOURCE_USAGE_FORM_SUBMIT_PAGE]: (socket, eventData) =>
      d.formsHandler.handleResourceUsageFormSubmitPage(socket, eventData),
    [AttractapEventType.RESOURCE_USAGE_FORM_CANCEL]: (socket, eventData) => {
      d.formsHandler.handleResourceUsageFormCancel(socket, eventData);
    },
    [AttractapEventType.READER_FIRMWARE_UPDATE_REQUIRED]: () => undefined,
    [AttractapEventType.REQUEST_RESOURCE_LIST]: (socket, eventData) =>
      d.resourceListService.sendResourceListToSocket(socket, { requestId: eventData.payload?.requestId }),
    [AttractapEventType.RESOURCE_LIST]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.READER_AUTHENTICATED]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.READER_LANGUAGE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.CARD_AUTHENTICATION_DATA]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.SUPERVISOR_CARD_AUTHENTICATION_DATA]: (socket, eventData) =>
      d.rejectServerEvent(socket, eventData),
    [AttractapEventType.SUPERVISION_RESOLVED]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.SUPERVISION_START]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.MASS_INTRODUCTION_START]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.MASS_INTRODUCTION_CARD_AUTHENTICATION_DATA]: (socket, eventData) =>
      d.rejectServerEvent(socket, eventData),
    [AttractapEventType.MASS_INTRODUCTION_RESULT]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.MASS_INTRODUCTION_UPDATE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.INTRODUCTION_GRANT_CARD]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.MASS_INTRODUCTION_END]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO]: (socket, eventData) =>
      d.rejectServerEvent(socket, eventData),
    [AttractapEventType.RESOURCE_USAGE_FORM_REQUEST]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.RESOURCE_USAGE_FORM_FIELDS]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.RESOURCE_USAGE_FORM_PAGE_RESULT]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    // Reader UI (ATT-1187). Server-to-reader types are rejected like the other server-side events.
    [AttractapEventType.UI_SLOT_UPDATE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.UI_STEP_REQUEST]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.UI_STEP_CANCEL]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.UI_STEP_RESULT]: (socket, eventData) => d.uiHandler.handleStepResult(socket, eventData),
    [AttractapEventType.UI_RENDER_REPORT]: (socket, eventData) => d.uiHandler.handleRenderReport(socket, eventData),
    [AttractapEventType.CARD_SESSION_ENDED]: (socket, eventData) => {
      // The reader signed the verified user out itself: the same as READER_SESSION_ENDED.
      if (d.uiHandler.handleCardSessionEnded(socket, eventData)) d.onReaderSessionEnded(socket);
    },
    [AttractapEventType.UI_SCREEN_OPEN]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.UI_SCREEN_CLOSE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.UI_SCREEN_DISMISSED]: (socket, eventData) =>
      d.uiHandler.handleScreenDismissed(socket, eventData),
    [AttractapEventType.UI_ACTION]: (socket, eventData) => d.uiHandler.handleAction(socket, eventData),
    // Plugin BLE (ATT-1033/ATT-1036): answers of the reader go to the driver, requests are server-only.
    [AttractapEventType.BLE_RESULT]: (socket, eventData) => d.readerBleDriver.handleMessage(socket, eventData),
    [AttractapEventType.BLE_SCAN_RESULT]: (socket, eventData) => d.readerBleDriver.handleMessage(socket, eventData),
    [AttractapEventType.BLE_NOTIFICATION]: (socket, eventData) => d.readerBleDriver.handleMessage(socket, eventData),
    [AttractapEventType.BLE_SESSION_ENDED]: (socket, eventData) => d.readerBleDriver.handleMessage(socket, eventData),
    [AttractapEventType.BLE_WATCH_STATE]: (socket, eventData) => d.readerBleDriver.handleMessage(socket, eventData),
    [AttractapEventType.BLE_WATCH_EVENT]: (socket, eventData) => d.readerBleDriver.handleMessage(socket, eventData),
    [AttractapEventType.BLE_WATCH_SET]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_SCAN]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_SESSION_OPEN]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_READ]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_WRITE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_SUBSCRIBE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_UNSUBSCRIBE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_CANCEL]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
    [AttractapEventType.BLE_SESSION_CLOSE]: (socket, eventData) => d.rejectServerEvent(socket, eventData),
  };
}
