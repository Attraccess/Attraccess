// Composition root: wires API/NFC/display callbacks, spawns tasks, runs loop
// FEATURE: application

#include "../application.hpp"
#include "../../serial/serialCommandHandler.hpp"
#include "../../platform.hpp"
#ifdef HAS_LVGL_DISPLAY
#include "../../display/shared/deviceFailureText.hpp"
#endif
#include <cstring>
#include <string>
#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#include "esp_task_wdt.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

void Application::setupApiCallbacks()
{
#ifdef HAS_LVGL_DISPLAY
  this->supervision.setup();
  this->setupReaderFlowCallbacks();
  this->setupBillingCallbacks();
  this->api.onDeviceName(
      [this](std::string deviceName) {
#ifdef DEMO_MODE
        // The demo transport owns its built-in name; supplied names stay literal.
        Display::setDemoDeviceName();
#else
        Display::setDeviceName(deviceName);
#endif
      });
#endif
#ifdef HAS_LVGL_DISPLAY
  this->api.setUsageStatsCallback([this](const API::UsageStats &stats) {
    lv_lock();
    if (this->unlocked && this->resourceIsSelected && stats.resourceId == this->selectedResourceId &&
        this->cardAuthenticationData.username == this->resourceList.authenticatedUsername)
      Display::resourceDetailsScreen.setUsageStats(stats);
    lv_unlock();
  });
#endif

  this->api.setResourceListUpdateCallback(
      [this](const API::ResourceList &resourceList) {
#ifdef HAS_LVGL_DISPLAY
        lv_lock();
        this->handleResourceListUpdate(resourceList);
        lv_unlock();
#else
        if (resourceList.count > 0) {
          this->selectedResourceId = resourceList.items[0].id;
          this->resourceIsDoor = resourceList.items[0].type == 1;
          this->resourceIsAccessOnlyDoor = resourceList.items[0].accessOnly;
        }
#endif
      });

#ifdef HAS_WS2812_LED
  this->api.setLedBrightnessChangedCallback(
      [this](uint8_t brightness) { this->led.setBrightness(brightness); });
#endif

  this->api.setCardAuthenticationDetailsResponseCallback(
      [this](API::CardAuthenticationDetailsResponse response) {
#ifdef HAS_LVGL_DISPLAY
        if (!this->cardAuthenticationPending || this->unlocked) {
          // A verified card the reader no longer waits for (its sign-in timed out or was given up): nobody is
          // signed in, but the server opened a card session and would keep sending that user's rows. End it like a
          // sign-out, decided on the LVGL task: a new tap sets cardAuthenticationPending before it takes the LVGL
          // lock and sends its CARD_DETECTED only after it, so the decision either sees that tap (and leaves its
          // verification alone) or goes out before it. Not while another card flow (enrollment, reset, supervision,
          // mass introduction) owns the reader: ending the login would abort that flow's card conversation.
          if (!this->unlocked && response.error.empty() && !response.cardSessionId.empty()) {
            Display::asyncCall(
                [](void *data) {
                  auto *self = static_cast<Application *>(data);
                  const bool otherCardFlow = self->state == APPLICATION_STATE_ENROLLMENT || self->state == APPLICATION_STATE_RESET ||
                                             self->state == APPLICATION_STATE_SUPERVISION ||
                                             self->state == APPLICATION_STATE_MASS_INTRODUCTION;
                  if (!self->cardAuthenticationPending && !self->unlocked && !otherCardFlow) self->endReaderLogin();
                },
                this);
          }
          return;
        }
#endif
        if (response.error.length() > 0) {
          // The server did not verify the card: never unlock, say why on the display.
          State::setUserLanguage(false);
          // Same line as the generic error path: lab tests read the server's verdict from it.
          this->logger.error((std::string("Reader reported error: ") + response.error).c_str());
          this->refusedCardGuard.recordVerdict(response.error, millis()); // a card verdict silences that card
          this->beeper.errorBeep();
#ifdef HAS_WS2812_LED
          this->cardRejectedLedPending = true;
#endif
          this->nfc.enableCardDetection();
#ifdef HAS_LVGL_DISPLAY
          struct Payload {
            Application *self;
            FirmwareI18n::Text message;
          };
          // Unknown, inactive and unverifiable cards get one answer (as a wrong-key card did on
          // firmware 1.x), so a copied UID does not reveal whether it belongs to a member. Other
          // reasons (busy, card pulled, update needed, ...) are the reader's to fix and are named.
          const bool rejectedCard = response.error == "CARD_AUTHENTICATION_FAILED" ||
                                    response.error == "CARD_NOT_FOUND" || response.error == "CARD_NOT_ACTIVE";
          auto *payload = new Payload{this, rejectedCard ? FirmwareI18n::Text(FirmwareI18n::Message::PleaseTapAValidNfcCard)
                                                         : FirmwareI18n::readerError(response.error)};
          Display::asyncCall(
              [](void *data) {
                auto *payload = static_cast<Payload *>(data);
                if (payload->self->cardAuthenticationPending && !payload->self->unlocked) {
                  payload->self->finishCardAuthentication(false);
                  payload->self->showSignInFailed(payload->message);
                }
                delete payload;
              },
              payload);
#endif
          return;
        }

        this->cardAuthenticationData = response;
#ifdef HAS_LVGL_DISPLAY
        if (this->currentProjectsUser != response.username) {
          this->clearProjectSelection();
        }
        this->currentProjectsUser = response.username;
        // Through the screen, so the refresh keeps the active search and stays the request it awaits.
        lv_lock();
        Display::projectSelectScreen.refreshProjects();
        lv_unlock();
#endif

        this->externalState = EXTERNAL_STATE_AUTHENTICATE_CARD;
      });

}

// Composition root: wires API/NFC/display callbacks, spawns tasks, runs loop
// FEATURE: application

#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#include "esp_task_wdt.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

void Application::setupErrorCallbacks()
{
#ifdef HAS_LVGL_DISPLAY
  // Insufficient balance special-case (with SumUp capability flag)
  this->api.setInsufficientBalanceCallback([this](bool sumUpEnabled) {
    this->beeper.errorBeep();

    struct Payload {
      Application *self;
      bool enabled;
    };
    Payload *pl = new Payload{this, sumUpEnabled};
    if (!pl)
      return;
    Display::asyncCall(
        [](void *u) {
          auto *p = (Payload *)u;
          if (!p || !p->self) {
            if (p)
              delete p;
            return;
          }
          p->self->finishReaderAction(false);
          p->self->handleFormsCancel();
          Display::resourceDetailsScreen.hideActionProgress();
          p->self->showInsufficientBalance(p->enabled);
          delete p;
        },
        pl);
  });
#endif

  // Errors the server reports for events that have no result callback of their own. `eventType`
  // is the event that carried the error; only errors that belong to something on screen get UI.
  this->api.setErrorCallback([this](const char *eventType, const char *code) {
#ifdef HAS_LVGL_DISPLAY
    this->logger.errorf("Reader error on %s: %s", eventType, code);
    struct ErrPayload {
      Application *self;
      std::string eventType;
      std::string code;
    };
    auto *p = new ErrPayload{this, eventType, code};
    Display::asyncCall(
        [](void *u) {
          auto *pl = static_cast<ErrPayload *>(u);
          pl->self->handleReaderError(pl->eventType, pl->code);
          delete pl;
        },
        p);
#else
    this->logger.errorf("Reader error on %s: %s", eventType, code);
    if (std::strcmp(eventType, "CARD_AUTHENTICATION_DATA") == 0) this->refusedCardGuard.recordVerdict(code, millis());
    this->beeper.errorBeep();
    if (this->state == APPLICATION_STATE_WAIT_FOR_CARD) {
      this->nfc.enableCardDetection();
    }
#endif
  });

}

// Composition root: wires API/NFC/display callbacks, spawns tasks, runs loop
// FEATURE: application

#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#include "esp_task_wdt.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

void Application::setupActionCallbacks()
{
#ifdef HAS_LVGL_DISPLAY
  this->api.setMaintenanceAnswerCallback([this](const API::MaintenanceAnswer &answer) {
    struct Payload { Application *self; API::MaintenanceAnswer answer; };
    Display::asyncCall([](void *data) {
      auto *payload = static_cast<Payload *>(data);
      payload->self->handleMaintenanceAnswer(payload->answer);
      delete payload;
    }, new Payload{this, answer});
  });

  this->api.setContactManagerAnswerCallback([this](uint32_t requestId, const std::string &error) {
    struct Payload { Application *self; uint32_t requestId; std::string error; };
    Display::asyncCall([](void *data) {
      auto *payload = static_cast<Payload *>(data);
      payload->self->handleContactAnswer(payload->requestId, payload->error);
      delete payload;
    }, new Payload{this, requestId, error});
  });

  // Action results: the completion, billing or failure screen, or the error on the button.
  this->api.setActionResultCallback([this](const API::ActionResult &result) {
    struct Payload { Application *self; API::ActionResult result; };
    auto *payload = new Payload{this, result};
    Display::asyncCall([](void *data) {
      auto *payload = static_cast<Payload *>(data);
      auto *self = payload->self;
      const auto &result = payload->result;
#if defined(HAS_WS2812_LED) && defined(HAS_LVGL_DISPLAY)
      self->ledActionResult(result);
#endif
      // A filed request needs no kept reason any more, nor does the owner's own session of its resource that ended
      // without one.
      const bool ownSessionEndedWithoutRequest =
          result.type == "STOP_RESOURCE_USAGE_SESSION" && result.maintenanceRequestFiled < 0 && result.hasOwnership &&
          result.endedOwnSession && self->pendingActionResourceId == self->maintenanceReasonDraftResourceId &&
          self->cardAuthenticationData.username == self->maintenanceReasonDraftUser;
      if (result.success && (result.type == "CREATE_MAINTENANCE_REQUEST" || result.maintenanceRequestFiled > 0 ||
                             ownSessionEndedWithoutRequest))
        self->clearMaintenanceReasonDraft();
      if (self->unlocked && self->pendingUiAction == result.type && self->api.isCurrentResourceAction(result.requestId) &&
          self->handleEndFailure(result)) {
        delete payload;
        return;
      }
      // While a usage form is open the server refuses its fields or pages as a START error
      // without a request id, also in stop flows: that is the form failing, not the action.
      if (self->unlocked && self->hasPendingFormRequest && !result.success && self->api.isCurrentResourceAction(result.requestId) &&
          (result.type == "START_RESOURCE_USAGE_SESSION" || result.type == "STOP_RESOURCE_USAGE_SESSION" ||
           result.type == "SWITCH_SESSION_PROJECT")) {
        self->handleFormFlowError(result);
        delete payload;
        return;
      }
      if (self->unlocked && self->pendingUiAction == result.type && self->api.isCurrentResourceAction(result.requestId)) {
        if (result.success && result.type == "STOP_RESOURCE_USAGE_SESSION" &&
            self->pendingActionType == PENDING_ACTION_STOP_SESSION && result.hasDuration &&
            result.hasOwnership && result.endedOwnSession) {
          self->beginSessionSummary(result);
          delete payload;
          return;
        }
        const uint32_t resourceId = self->pendingUiResourceId;
        const std::string resourceName = self->resourceNameOf(resourceId);
        const bool returnToList = self->returnToListAfterAction;
        const bool stopCarriedReason = !self->pendingActionMaintenanceReason.empty();
        self->finishReaderAction(result.success);
        if (result.success && result.maintenanceRequestFiled > 0)
          self->actionCompletionMessage = FirmwareI18n::Message::MaintainersNotified;
        const FirmwareI18n::Text despite = result.success ? DeviceFailureText::endedDespite(result.endedDespite) : FirmwareI18n::Text();
        if (!despite.empty()) self->actionCompletionWarning = despite;
        else if (result.success && result.maintenanceRequestFiled == 0)
          self->actionCompletionWarning = FirmwareI18n::Message::ReportNotSentAfterStop;
        if (result.success) {
          self->completionSubject = resourceName;
          // The confirmation of a switch names where the session is booked now.
          if (result.type == "SWITCH_SESSION_PROJECT")
            self->completionSubject = result.projectName.empty()
                ? FirmwareI18n::messageText(FirmwareI18n::Message::NoProject, State::getActiveLanguage())
                : result.projectName;
          self->onActionResult(result.type);
          if (!result.billingTotal.empty()) {
            self->restartSessionTimeout();
            self->billingSummaryShown = true;
            const auto showTotal = [self, returnToList, resourceName, total = result.billingTotal] {
              self->showStatus(StatusScreen::billing(FirmwareI18n::Text::literal(total) /* i18n-data: Server-supplied formatted billing total; preserve exact amount and currency. */,
                                                     FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */),
                               returnToList);
            };
            // That the machine may still be on comes first; the total follows it.
            if (despite.empty()) showTotal();
            else self->showStatus(StatusScreen::warning(FirmwareI18n::Message::UsageEnded, despite), false, showTotal);
          }
        }
        else {
          self->handleFormsCancel();
          self->reportActionFailure(result, resourceId, returnToList, stopCarriedReason);
        }
      }
      delete payload;
    }, payload);
  });
#endif

  this->api.setFirmwareUpdateMetaCallback([this](std::string availableVersion) {
    // Card polling can disrupt Wi-Fi on the reader. Keep NFC stopped through
    // reconnect/resume as well as the initial transfer.
    this->firmwareUpdateActive = true;
    const bool nfcStopped = this->nfc.suspend();
#ifdef HAS_LVGL_DISPLAY
    if ((this->enrollPhase != ENROLL_PHASE_NONE && this->enrollPhase != ENROLL_PHASE_SUCCESS) ||
        this->externalState == EXTERNAL_STATE_ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO)
      this->api.sendEnrollNewCardCancel();
    if ((this->resetPhase != RESET_PHASE_NONE && this->resetPhase != RESET_PHASE_SUCCESS) ||
        this->externalState == EXTERNAL_STATE_RESET_NFC_CARD)
      this->api.sendResetNfcCardCancel();
    this->enrollPhase = ENROLL_PHASE_NONE;
    this->resetPhase = RESET_PHASE_NONE;
    this->cardAuthenticationPending = false;
    this->enrollSucceeded = false;
    this->enrollErrorPending = false;
    this->resetSucceeded = false;
    this->resetErrorPending = false;
    this->cardRelay.cancel();
#endif
    this->externalState = EXTERNAL_STATE_FIRMWARE_UPDATE;
    this->availableFirmwareVersion = availableVersion;
    return nfcStopped;
  });

  this->api.setFirmwareUpdateProgressCallback([this](int percent) {
    this->logger.debugf("Got firmware update pct %d", percent);
    this->externalState = EXTERNAL_STATE_FIRMWARE_UPDATE;
    this->firmwareUpdateProgressPct = percent;
  });

}

// Composition root: wires API/NFC/display callbacks, spawns tasks, runs loop
// FEATURE: application

#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#include "esp_task_wdt.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

void Application::setupDisplayCallbacks()
{
#ifdef HAS_LVGL_DISPLAY
  Display::resourceDetailsScreen.setButtonClickCallback(
      [this](ResourceDetailsScreen::ButtonClickEventData evt) {
        this->handleResourceDetailsButtonClick(evt);
      });

  ManagePage::setLogoutCallback([this] { this->logoutReader(); });

  Display::resourceDetailsScreen.setOpenProjectsCallback([this]() { this->openProjects(); });
  Display::resourceDetailsScreen.setOpenExtendCallback([this](uint32_t usageId) { this->openExtendScreen(usageId); });
  Display::projectSelectScreen.setProjectsPageRequestCallback(
      [this](uint32_t page, const std::string &search) { return this->requestProjectsPage(page, search); });
  Display::projectSelectScreen.setCallbacks(
      [this](uint32_t projectId, const std::string &projectName) { this->handleProjectPicked(projectId, projectName); },
      [this]() { this->cancelProjectPicker(); });
  Display::formsScreen.setFormPageNextCallback(
      [this](const API::FormPageSubmission &page) {
        this->handleFormPageNext(page);
      });
  Display::formsScreen.setFormPageBackCallback(
      [this]() { this->handleFormPageBack(); });
  Display::formsScreen.setFormsCancelCallback(
      [this]() { this->handleFormsCancel(); });

  Display::setPinScreen.setOnPinConfirmedCallback(
      [this](std::string pin) { Settings::setDevicePin(pin); });

  Display::connectionConfigurationScreen.setOnCancelPinLockCallback([this]() {
    this->settingsOpenedByUser = false;
    Display::transitionToScreen(&Display::initScreen);
    this->state = APPLICATION_STATE_BOOT;
    this->api.enableConnectionAttempts();
  });

  Display::connectionConfigurationScreen.setOnSaveCallback(
      [this](const ConnectionConfigurationScreen::ConnectionConfig &cfg) {
        this->handleConnectionConfigurationSave(cfg);
      });

  Display::connectionConfigurationScreen.setOnResetCertificateCallback(
      [this]() { this->api.resetCertificateTrust(); });

#ifdef HAS_POWER_BUTTON
  Display::connectionConfigurationScreen.setOnPowerOffCallback(
      [this]() { this->ioExpander.powerOff(); });
#endif

  Display::initScreen.setOnOpenSettingsCallback([this]() {
#ifdef DEMO_MODE
    Display::transitionToScreen(&Display::demoSettingsScreen);
#else
    this->state = APPLICATION_STATE_CONFIGURATION_REQUIRED;
    this->settingsOpenedByUser = true;
    this->api.disableConnectionAttempts();
    Display::connectionConfigurationScreen.enablePinLock();
    Display::transitionToScreen(&Display::connectionConfigurationScreen);
#endif
  });

  // Hidden maintenance drawer (pull down from the top edge)
  Display::setDrawerAvailableCallback([this]() {
    return !this->sessionSummaryActive && !this->cardAuthenticationPending && this->pendingUiAction.empty() &&
           !this->waitingForResourceRefresh && !this->hasPendingFormRequest && !this->uiStepOpen &&
           this->state != APPLICATION_STATE_SUPERVISION && this->state != APPLICATION_STATE_MASS_INTRODUCTION;
  });
  Display::setOnOpenSettingsCallback([this]() {
#ifdef DEMO_MODE
    Display::transitionToScreen(&Display::demoSettingsScreen);
#else
    this->state = APPLICATION_STATE_CONFIGURATION_REQUIRED;
    this->settingsOpenedByUser = true;
    this->api.disableConnectionAttempts();
    Display::connectionConfigurationScreen.enablePinLock();
    Display::transitionToScreen(&Display::connectionConfigurationScreen);
#endif
  });

#ifdef DEMO_MODE
  Display::demoSettingsScreen.setStartScanCallback([this]() {
    this->demoPendingScanActive = true;
    this->demoPendingScanReady = false;
    this->nfc.resetCardPresence();
    this->nfc.enableCardDetection();
  });
  Display::demoSettingsScreen.setCancelScanCallback([this]() {
    this->demoPendingScanActive = false;
    this->demoPendingScanReady = false;
    this->nfc.disableCardDetection();
  });
#ifdef HAS_POWER_BUTTON
  Display::demoSettingsScreen.setPowerOffCallback(
      [this]() { this->ioExpander.powerOff(); });
#endif
#endif

  Display::resourceListScreen.setResourceSelectionCallback(
      [this](const API::ResourceBrief &resource) {
        if (!this->pendingUiAction.empty() || this->waitingForResourceRefresh || this->cardAuthenticationPending) return;
        this->returnToListAfterAction = false;
        this->selectResource(resource);
      });
  Display::resourceListScreen.setActionCallback([this](const API::ResourceBrief &resource, ResourceListAction action) {
    this->handleResourceListAction(resource, action);
  });
  this->setupSessionPages();
  Display::resourceListScreen.setLogoutCallback([this] { this->logoutReader(); });
  Display::lockscreen.setBackCallback([this] {
    if (this->cardAuthenticationPending) return;
    this->resourceIsSelected = false;
    this->selectedResourceId = 0;
  });

  Display::setTouchCallback(
      [this](int16_t x, int16_t y) { this->handleTouch(x, y); });

#endif
}
