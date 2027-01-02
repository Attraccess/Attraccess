// The Lite's LED ring: what it shows for the application state (ATT-1371: and the Bluetooth setup).
// FEATURE: application-led

#ifdef HAS_WS2812_LED

#include "application.hpp"
#include "../bt_setup/bt_setup.hpp"
#include "../connection_help/connection_help.hpp"
#include "../led/led_bt_setup.hpp"
#include "../rfid/reader_module.hpp"

// How often the ring blinks red for what is wrong (ATT-2064), 0 for nothing. The pairing colours the admin compares and
// a firmware update keep the ring, and so does a browser connected over Bluetooth.
uint8_t Application::problemBlinks(LedController::LedState shown) const {
  using connection_help::Cause;
  if (shown == LedController::LED_STATE_FIRMWARE_UPDATE || bt_setup::linked()) return 0;
  const Cause cause = ConnectionHelp::shown();
  if (cause != Cause::None) return connection_help::blinkCount(cause);
  if (shown != LedController::LED_STATE_ENROLLMENT_PENDING && ReaderModule::missing())
    return connection_help::blinkCount(Cause::ReaderModule);
  return 0;
}

void Application::updateLedState() {
  LedController::LedState ledState;
  switch (this->state) {
  case APPLICATION_STATE_CONFIGURATION_REQUIRED:
    ledState = LedController::LED_STATE_CONFIG_REQUIRED;
    break;
  case APPLICATION_STATE_INIT:
    ledState = LedController::LED_STATE_INIT;
    break;
  case APPLICATION_STATE_AUTHENTICATE_CARD:
    ledState = LedController::LED_STATE_AUTHENTICATE_CARD;
    break;
  case APPLICATION_STATE_NO_RESOURCES:
    ledState = LedController::LED_STATE_NO_RESOURCES;
    break;
  case APPLICATION_STATE_WAIT_FOR_CARD:
    ledState = LedController::LED_STATE_WAIT_FOR_CARD;
    break;
  case APPLICATION_STATE_FIRMWARE_UPDATE:
    ledState = LedController::LED_STATE_FIRMWARE_UPDATE;
    break;
  case APPLICATION_STATE_PENDING_APPROVAL: {
    // The ring shows the pattern the admin compares; a stale one must not match another reader.
    ledState = LedController::LED_STATE_ENROLLMENT_PENDING;
    const State::EnrollmentState enrollment = State::getEnrollmentState();
    this->led.setEnrollmentPattern(enrollment.hasPattern && !enrollment.stale, enrollment.pattern);
    break;
  }
  default:
    ledState = LedController::LED_STATE_WAIT_FOR_CARD;
    break;
  }
  // The Bluetooth setup replaces "Configuration Required" and "Initializing" while its window is open; the pairing
  // pattern keeps the ring (led_bt_setup.hpp).
  const LedBtSetup::Base base = ledState == LedController::LED_STATE_CONFIG_REQUIRED ? LedBtSetup::Base::ConfigRequired
                                : ledState == LedController::LED_STATE_INIT         ? LedBtSetup::Base::Init
                                : ledState == LedController::LED_STATE_ENROLLMENT_PENDING
                                    ? LedBtSetup::Base::PairingPending
                                    : LedBtSetup::Base::Other;
  if (LedBtSetup::shows(base, bt_setup::isOpen())) ledState = LedController::LED_STATE_BT_SETUP;
  this->led.setState(ledState);
  this->led.setProblem(this->problemBlinks(ledState), bt_setup::isOpen() && !bt_setup::linked());

  // Flash the result of a pairing request exactly once.
  const uint8_t outcome = State::consumeEnrollmentOutcome();
  if (outcome == State::ENROLLMENT_OUTCOME_ACCEPTED) {
    this->led.triggerSuccess();
  } else if (outcome == State::ENROLLMENT_OUTCOME_FAILED) {
    this->led.triggerError();
  }
  // A card the server did not verify: the error flash, as for a wrong-key card on firmware 1.x.
  if (this->cardRejectedLedPending) {
    this->cardRejectedLedPending = false;
    this->led.triggerError();
  }
}

#endif
