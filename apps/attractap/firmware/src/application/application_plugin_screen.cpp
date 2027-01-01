// Plugin screens and plugin buttons (ATT-1572): opens, replaces and closes the screen the server sends, reports taps
// and keeps the reader free when an answer does not come. ui::ScreenFlow decides, this file draws and sends. Everything
// here runs under lv_lock().
// FEATURE: application-plugin-screen

#include "application.hpp"
#include "../platform.hpp"

#ifdef HAS_LVGL_DISPLAY
#include <memory>

#include "../display/ui/ui_screen_builder.hpp"

void Application::setupPluginScreenCallbacks()
{
  // Messages arrive on the inbound-dispatch task; the screen belongs to LvglTask.
  this->api.setUiScreenOpenCallback([this](ui::ScreenRecord *record) {
    struct Payload { Application *self; ui::ScreenRecord *record; };
    Display::asyncCall([](void *data) {
      std::unique_ptr<Payload> p(static_cast<Payload *>(data));
      p->self->handlePluginScreenOpen(p->record);
    }, new Payload{this, record});
  });
  this->api.setUiScreenCloseCallback([this](const API::UiScreenClose &close) {
    struct Payload { Application *self; API::UiScreenClose close; };
    Display::asyncCall([](void *data) {
      std::unique_ptr<Payload> p(static_cast<Payload *>(data));
      p->self->handlePluginScreenClose(p->close);
    }, new Payload{this, close});
  });
  this->api.setUiScreenResetCallback([this] {
    Display::asyncCall([](void *data) { static_cast<Application *>(data)->resetPluginScreen(); }, this);
  });

  Display::pluginScreen.setOnBack([this] { this->handlePluginScreenBack(); });
  Display::pluginScreen.setOnTap([this](const char *id, bool hasValue, int32_t value) {
    ui::PluginTap tap;
    tap.actionId = id;
    tap.hasValue = hasValue;
    tap.value = value;
    tap.screenId = this->pluginFlow.screenId();
    tap.revision = this->pluginFlow.revision();
    return this->state == APPLICATION_STATE_PLUGIN_SCREEN && this->pluginFlow.isOpen() && this->sendPluginTap(tap);
  });
  Display::resourceDetailsScreen.setPluginActionCallback([this](const ui::PluginTap &tap) {
    return this->state == APPLICATION_STATE_UNLOCKED && this->pendingUiAction.empty() && !this->waitingForResourceRefresh &&
           this->sendPluginTap(tap);
  });
}

bool Application::sendPluginTap(ui::PluginTap tap)
{
  if (!this->unlocked) return false;
  tap.seq = this->pluginFlow.beginTap(millis());
  if (!tap.seq) return false; // one answer at a time
  if (this->api.sendUiAction(tap)) return true;
  this->pluginFlow.cancelTap();
  return false;
}

// Whether the resource page is what the user looks at and nothing else is under way on it.
bool Application::pluginScreenMayOpen(uint32_t resourceId) const
{
  if (!this->unlocked || !this->resourceIsSelected || this->selectedResourceId != resourceId) return false;
  if (this->state == APPLICATION_STATE_PLUGIN_SCREEN) return true;
  return this->state == APPLICATION_STATE_UNLOCKED && Display::isActive(&Display::resourceDetailsScreen) &&
         this->pendingUiAction.empty() && !this->waitingForResourceRefresh && !this->hasPendingFormRequest && !this->uiStepOpen;
}

void Application::handlePluginScreenOpen(ui::ScreenRecord *record)
{
  std::unique_ptr<ui::ScreenRecord, void (*)(ui::ScreenRecord *)> owned(record, ui::freeScreenRecord);
  if (!this->pluginScreenMayOpen(record->resourceId)) {
    // The user went on to something else while the plugin was answering.
    if (this->pluginFlow.isPending() && !this->pluginFlow.isOpen()) this->releasePluginTap();
    this->api.sendUiScreenDismissed(record->screenId, ui::dismissName(ui::ScreenDismiss::Replaced));
    return;
  }
  const bool answered = this->pluginFlow.isPending();
  switch (this->pluginFlow.onOpen(record->screenId, record->revision)) {
  case ui::ScreenFlow::Open::Ignore: return;
  case ui::ScreenFlow::Open::Unwanted:
    this->api.sendUiScreenDismissed(record->screenId, ui::dismissName(ui::ScreenDismiss::NoAnswer));
    return;
  case ui::ScreenFlow::Open::Show:
  case ui::ScreenFlow::Open::Replace: break;
  }
  Display::resourceDetailsScreen.releasePluginActions();
  if (!record->renderable) {
    this->failPluginScreen();
    return;
  }
  ui::freeScreenRecord(this->deferredPluginScreen);
  this->deferredPluginScreen = nullptr;
  if (this->state == APPLICATION_STATE_PLUGIN_SCREEN) {
    // The server refreshed the page by itself: not under a finger, or the tap would be lost (tickPluginScreen).
    if (!answered && Display::pluginScreen.isTouched()) this->deferredPluginScreen = owned.release();
    else if (!Display::pluginScreen.show(owned.release())) this->failPluginScreen();
    return;
  }
  this->state = APPLICATION_STATE_PLUGIN_SCREEN;
  this->restartSessionTimeout();
  // The resource page is freed after the switch. With room for both the new page shows at once, otherwise a moment
  // later in its place.
  if (ui::poolHasRoomForScreen(*record)) {
    Display::transitionToScreen(&Display::pluginScreen);
    if (!Display::pluginScreen.show(owned.release())) this->failPluginScreen();
    return;
  }
  this->deferredPluginScreen = owned.release();
  Display::transitionToScreen(&Display::pluginScreen, [this] {
    ui::ScreenRecord *next = this->deferredPluginScreen;
    this->deferredPluginScreen = nullptr;
    if (!next) return;
    if (this->state != APPLICATION_STATE_PLUGIN_SCREEN || !this->pluginFlow.isOpen()) ui::freeScreenRecord(next);
    else if (!Display::pluginScreen.show(next)) this->failPluginScreen();
  });
}

void Application::handlePluginScreenClose(const API::UiScreenClose &close)
{
  const auto verdict = this->pluginFlow.onClose(close.hasScreen ? close.screenId.c_str() : nullptr);
  if (verdict == ui::ScreenFlow::Close::Ignore) return;
  Display::resourceDetailsScreen.releasePluginActions();
  const bool wasOpen = verdict == ui::ScreenFlow::Close::CloseScreen;
  if (close.notice.empty() && !close.failed) {
    if (wasOpen) this->leavePluginScreen();
    return;
  }
  this->showPluginNotice(close, wasOpen);
}

// Back to the resource page with the next routing pass.
void Application::leavePluginScreen()
{
  if (this->state != APPLICATION_STATE_PLUGIN_SCREEN) return;
  this->state = APPLICATION_STATE_UNLOCKED;
  this->rerouteRequested = true;
}

// A message in place of the plugin screen, or over the resource page when none was open.
void Application::showPluginStatus(StatusScreen::Config config, bool wasOpen)
{
  if (!wasOpen) {
    this->showStatus(std::move(config));
    return;
  }
  Display::pluginScreen.clear(); // it stays loaded under the message; its content need not
  if (this->state == APPLICATION_STATE_PLUGIN_SCREEN) this->state = APPLICATION_STATE_UNLOCKED;
  this->showStatus(std::move(config), true);
}

void Application::showPluginNotice(const API::UiScreenClose &close, bool wasOpen)
{
  using FirmwareI18n::Message;
  const bool failed = close.failed || close.tone == ui::Tone::Danger;
  if (close.notice.empty()) {
    this->beeper.errorBeep();
    this->showPluginStatus(StatusScreen::error(Message::PluginActionFailed, Message::PleaseTryAgain), wasOpen);
    return;
  }
  const auto text = FirmwareI18n::Text::literal(close.notice) /* i18n-data: Plugin notice, localized by the plugin. */;
  const bool warning = close.tone == ui::Tone::Warning, success = close.tone == ui::Tone::Success;
  // Up to a line or two it is the message itself; a longer one gets a title of the host.
  const bool isTitle = close.noticeChars <= 40;
  const FirmwareI18n::Text title = isTitle ? text
                                   : failed  ? FirmwareI18n::Text(Message::PluginActionFailed)
                                   : success ? FirmwareI18n::Text(Message::PluginNoticeDone)
                                             : FirmwareI18n::Text(Message::PluginNotice);
  const FirmwareI18n::Text body = isTitle ? FirmwareI18n::Text() : text;
  StatusScreen::Config config = failed    ? StatusScreen::error(title, body)
                                : warning ? StatusScreen::warning(title, body)
                                : success ? StatusScreen::success(title, body)
                                          : StatusScreen::info(title, body);
  if (!isTitle) config.autoReturnMs = 6000; // a success is gone after 2.5 s otherwise
  if (failed || warning) this->beeper.errorBeep();
  this->showPluginStatus(std::move(config), wasOpen);
}

// The page cannot be drawn: broken, newer than this firmware or too large for the memory left.
void Application::failPluginScreen()
{
  this->logger.error("Plugin screen cannot be shown");
  this->dismissPluginScreen(ui::ScreenDismiss::Unrenderable);
  this->beeper.errorBeep();
  this->showPluginStatus(StatusScreen::warning(FirmwareI18n::Message::PluginScreenUnavailable,
                                               FirmwareI18n::Message::PluginScreenUnavailableHint), true);
}

// Forgets the open screen and tells the server. The caller decides what shows next.
void Application::dismissPluginScreen(ui::ScreenDismiss reason)
{
  if (this->pluginFlow.isOpen()) this->api.sendUiScreenDismissed(this->pluginFlow.screenId(), ui::dismissName(reason));
  this->pluginFlow.closeLocally();
  ui::freeScreenRecord(this->deferredPluginScreen);
  this->deferredPluginScreen = nullptr;
}

void Application::releasePluginTap()
{
  this->pluginFlow.cancelTap();
  Display::resourceDetailsScreen.releasePluginActions();
}

void Application::handlePluginScreenBack()
{
  if (this->state != APPLICATION_STATE_PLUGIN_SCREEN || !this->pluginFlow.isOpen()) return;
  const ui::ScreenRecord *record = Display::pluginScreen.record();
  if (record && record->backIsAction && !this->pluginFlow.isPending()) {
    ui::PluginTap tap;
    tap.actionId = ui::BACK_ACTION;
    tap.screenId = this->pluginFlow.screenId();
    tap.revision = this->pluginFlow.revision();
    if (this->sendPluginTap(tap)) {
      Display::pluginScreen.waitForAnswer();
      return;
    }
  }
  // Back always works: while an answer is awaited, or when it cannot be asked for, it closes the screen.
  this->dismissPluginScreen(ui::ScreenDismiss::Back);
  this->leavePluginScreen();
}

// The connection is new or gone: the server has forgotten the screen.
void Application::resetPluginScreen()
{
  this->pluginFlow.resetConnection();
  ui::freeScreenRecord(this->deferredPluginScreen);
  this->deferredPluginScreen = nullptr;
  Display::resourceDetailsScreen.releasePluginActions();
  this->leavePluginScreen();
}

void Application::tickPluginScreen()
{
  if (!this->pluginFlow.isOpen() && !this->pluginFlow.isPending()) return;
  const bool open = this->pluginFlow.isOpen();
  // Something of the core took the reader: an update, a step, another resource. Its screen stays.
  if (open && (this->state != APPLICATION_STATE_PLUGIN_SCREEN || !this->resourceIsSelected)) {
    this->dismissPluginScreen(ui::ScreenDismiss::Replaced);
    this->leavePluginScreen();
    return;
  }
  if (!open && this->state != APPLICATION_STATE_UNLOCKED) {
    this->releasePluginTap();
    return;
  }
  // A refreshed page that waited for the finger to lift. Before the first page there is no record.
  if (open && this->deferredPluginScreen && Display::pluginScreen.record() && !Display::pluginScreen.isTouched() &&
      !this->pluginFlow.isPending()) {
    ui::ScreenRecord *next = this->deferredPluginScreen;
    this->deferredPluginScreen = nullptr;
    if (!Display::pluginScreen.show(next)) this->failPluginScreen();
    return;
  }
  if (!this->pluginFlow.answerOverdue(millis())) return;
  this->logger.error("No answer to a tap on a plugin button");
  this->dismissPluginScreen(ui::ScreenDismiss::NoAnswer);
  Display::resourceDetailsScreen.releasePluginActions();
  // Nobody looks at the resource page any more (a picker covers it): only unlock.
  if (!open && !Display::isActive(&Display::resourceDetailsScreen)) return;
  this->beeper.errorBeep();
  this->showPluginStatus(StatusScreen::error(FirmwareI18n::Message::PluginNoAnswer, FirmwareI18n::Message::PluginNoAnswerHint),
                         open);
}
#endif
