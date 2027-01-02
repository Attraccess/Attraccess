// What the reader shows while it has no session with its server, and while its card reader module does not answer
// (ATT-2064): the connection error, the pairing code, or the connecting screen, in this order; then the module error.
// FEATURE: application-connection

#include "application.hpp"
#include "../connection_help/connection_help.hpp"
#include "../platform.hpp"
#include "../rfid/reader_module.hpp"
#ifdef HAS_LVGL_DISPLAY
#include "../bt_setup/bt_setup.hpp"

#include <atomic>

namespace {
// "Try again" on the error screen. The click runs on LvglTask, the retry on the main loop.
std::atomic<bool> retryPressed{false};
}

void Application::setupConnectionProblemScreen() {
  Display::connectionProblemScreen.setOnRetryCallback([]() { retryPressed = true; });
  Display::connectionProblemScreen.setOnOpenSettingsCallback([this]() { this->openConnectionSettings(); });
}

void Application::openConnectionSettings() {
#ifdef DEMO_MODE
  Display::transitionToScreen(&Display::demoSettingsScreen);
#else
  this->state = APPLICATION_STATE_CONFIGURATION_REQUIRED;
  this->settingsOpenedByUser = true;
  this->api.disableConnectionAttempts();
  Display::connectionConfigurationScreen.enablePinLock();
  Display::transitionToScreen(&Display::connectionConfigurationScreen);
#endif
}

void Application::dropCardFlows() {
  // Drop any pending/active enrollment. The trigger is set asynchronously by
  // the websocket task; if a disconnect races it, a stale trigger would
  // relaunch a dead enrollment screen on reconnect (server session is gone),
  // looping USER_NOT_SET errors until timeout. Clear it here, before the
  // INIT early-return of the caller.
  if (this->externalState == EXTERNAL_STATE_ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO ||
      this->enrollPhase != ENROLL_PHASE_NONE) {
    this->externalState = EXTERNAL_STATE_NONE;
    this->enrollPhase = ENROLL_PHASE_NONE;
  }
  // Same rationale for a pending/active reset: a stale trigger would relaunch
  // a dead reset screen on reconnect (the server session is gone).
  if (this->externalState == EXTERNAL_STATE_RESET_NFC_CARD ||
      this->resetPhase != RESET_PHASE_NONE) {
    this->externalState = EXTERNAL_STATE_NONE;
    this->resetPhase = RESET_PHASE_NONE;
  }
}

void Application::enterProblemScreen() {
  if (this->state == APPLICATION_STATE_PROBLEM) return;
  this->state = APPLICATION_STATE_PROBLEM;
  Display::transitionToScreen(&Display::connectionProblemScreen);
}

// The error screen while the reader knows why it does not connect. It keeps trying behind it.
bool Application::showConnectionProblem() {
  const ConnectionHelp::Snapshot help = ConnectionHelp::snapshot();
  const bool retry = retryPressed.exchange(false);
  if (help.shown == connection_help::Cause::None) return false; // the caller leaves the screen
  // Whoever watches the network status or works in the settings is not interrupted.
  if (Display::isActive(&Display::networkStatusScreen) || this->state == APPLICATION_STATE_CONFIGURATION_REQUIRED) return true;
  if (retry) this->api.retryConnection();

  ConnectionProblemScreen::Content content;
  content.cause = help.shown;
  if (help.shown == connection_help::Cause::Network) {
    content.wifi = Settings::getNetworkConfig().ssid;
  } else {
    const AttraccessApiConfig server = Settings::getAttraccessApiConfig();
    content.server = server.hostname + ":" + std::to_string(server.port);
    content.useSSL = server.useSSL;
  }
  content.retrying = help.retrying || retry;
  content.offerBluetooth = bt_setup::offerHelp();
  Display::connectionProblemScreen.show(content);
  this->enterProblemScreen();
  return true;
}

// The card reader module does not answer although the reader restarted for it. Everything else keeps working, so this
// waits until nobody is signed in.
bool Application::showReaderModuleProblem() {
  if (!ReaderModule::missing()) {
    // Nothing else leaves the error screen of a reader that is connected (again).
    if (this->state == APPLICATION_STATE_PROBLEM) this->state = APPLICATION_STATE_INIT;
    return false;
  }
  if (retryPressed.exchange(false)) {
    this->logger.info("Restarting to look for the card reader module");
    ReaderModule::restartReader();
  }
  if (this->unlocked || this->cardAuthenticationPending || this->sessionSummaryActive) return false;
  this->dropCardFlows();
  this->massIntroduction.preempt(millis());
  ConnectionProblemScreen::Content content;
  content.cause = connection_help::Cause::ReaderModule;
  Display::connectionProblemScreen.show(content);
  this->enterProblemScreen();
  return true;
}
#endif

bool Application::processConnectionState()
{
  State::ApiState apiState = State::getApiState();
  State::NetworkState networkState = State::getNetworkState();
  State::WebsocketState websocketState = State::getWebsocketState();
  if (!apiState.authenticated ||
      (!networkState.ethernet_connected && !networkState.wifi_connected) ||
      !websocketState.connected) {
    // The server's commands for an open card conversation can no longer arrive, and a late one
    // after the reconnect belongs to a session the server already dropped: close it now instead of
    // keeping the card (and presence probing) blocked until the relay's own timeout.
    this->cardRelay.cancel();
#ifdef HAS_LVGL_DISPLAY
    this->resetSessionOnDisconnect();
    this->dropCardFlows();
    this->supervision.onDisconnect();
    this->massIntroduction.onDisconnect();
    this->resourcePictures.onDisconnect();
#endif
#ifdef HAS_LVGL_DISPLAY
    if (this->showConnectionProblem()) return true;
#endif
    // A reader without credentials shows the code (screen) or pattern (ring) an admin approves.
    const State::EnrollmentState enrollment = State::getEnrollmentState();
    if (enrollment.pending || enrollment.pairingRemoved) {
      if (this->state != APPLICATION_STATE_PENDING_APPROVAL) {
        this->logger.debug("Waiting for pairing approval");
        this->state = APPLICATION_STATE_PENDING_APPROVAL;
#ifdef HAS_LVGL_DISPLAY
        Display::transitionToScreen(&Display::pendingApprovalScreen);
#endif
      }
      return true;
    }

#ifdef HAS_LVGL_DISPLAY
        // The network status shows the drop to whoever watches it; the init screen follows
        // once it is closed.
        if (Display::isActive(&Display::networkStatusScreen))
        {
            return true;
        }
#endif

        if (this->state == APPLICATION_STATE_INIT)
        {
            return true;
        }

        // User intentionally opened settings from the init screen — don't force back to init.
        if (this->state == APPLICATION_STATE_CONFIGURATION_REQUIRED)
        {
            return true;
        }

    this->logger.debug(
        "API state is not authenticated, network state is not connected, "
        "websocket state is not connected, showing init screen");
    this->state = APPLICATION_STATE_INIT;

#ifdef HAS_LVGL_DISPLAY
    Display::transitionToScreen(&Display::initScreen);
#endif
    return true;
  }

#ifdef HAS_LVGL_DISPLAY
  return this->showReaderModuleProblem();
#else
  return false;
#endif
}
