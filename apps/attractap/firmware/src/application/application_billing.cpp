// Balance, prices, running cost and top-up of the signed-in person (ATT-1570). The server calculates and formats every
// amount; the reader asks, shows the answer and forgets it at sign-out.
// FEATURE: application-billing

#include "application.hpp"
#include "../display/shared/billingText.hpp"
#include "../display/shared/resultLayout.hpp"
#include "../platform.hpp"
#include <algorithm>

#ifdef HAS_LVGL_DISPLAY
namespace {
using FirmwareI18n::Message;
using FirmwareI18n::Text;

constexpr uint32_t ANSWER_TIMEOUT_MS = 10000;
constexpr uint32_t TOP_UP_START_TIMEOUT_MS = 25000;
// The server watches a payment a little longer than the reader waits for it.
constexpr uint32_t PAYMENT_WAIT_MS = 120000;
constexpr uint32_t PAYMENT_RESULT_MS = 8000;

// millis() as "when", where 0 means never.
uint32_t stampNow() { return std::max<uint32_t>(millis(), 1); }
bool overdue(uint32_t since, uint32_t limit) { return since && millis() - since >= limit; }
} // namespace

template <typename Result>
void Application::whileSignedIn(const Result &result, void (Application::*handler)(const Result &)) {
  struct Payload {
    Application *self;
    uint32_t login;
    Result result;
    void (Application::*handler)(const Result &);
  };
  Display::asyncCall(
      [](void *data) {
        auto *payload = static_cast<Payload *>(data);
        // Every answer belongs to an open billing page. A firmware update may have taken the reader over meanwhile.
        if (payload->self->unlocked && payload->self->billing.login == payload->login &&
            payload->self->state == APPLICATION_STATE_TOP_UP)
          (payload->self->*payload->handler)(payload->result);
        delete payload;
      },
      new Payload{this, this->billing.login, result, handler});
}

void Application::setupBillingCallbacks() {
  this->api.setBalanceCallback([this](const API::BalanceResult &result) { this->whileSignedIn(result, &Application::handleBalance); });
  this->api.setPricesCallback([this](const API::PricesResult &result) { this->whileSignedIn(result, &Application::handlePrices); });
  this->api.setTopUpStartCallback([this](const API::TopUpStartResult &result) { this->whileSignedIn(result, &Application::handleTopUpStart); });
  this->api.setTopUpOutcomeCallback([this](const API::TopUpOutcome &outcome) { this->whileSignedIn(outcome, &Application::handleTopUpOutcome); });

  Display::resourceListScreen.setBalanceCallback([this] { this->openBalance(); });
  Display::resourceDetailsScreen.setBillingCallbacks(
      {[this] { this->openBalance(); }, [this] { this->openPrices(); }, [this] { this->openCost(); }});
  Display::balanceScreen.setCallbacks({[this] { this->leaveBalance(); }, [this] { this->logoutReader(); },
                                       [this] { this->openTopUpAmounts(false); }, [this] { this->requestBalance(); }});
  Display::billingTableScreen.setCallbacks({[this] { this->leaveTopUp(); }, [this] { this->logoutReader(); },
                                            [this] { this->openBalance(); }, [this] { this->requestPrices(); }});
  Display::topUpAmountsScreen.setCallbacks({[this](uint32_t amount) { this->sendTopUp(amount); }, [this] { this->openTopUpKeypad(); },
                                            [this] {
                                              if (this->billing.afterRefusedStart) this->leaveTopUp();
                                              else this->openBalance();
                                            }});
  Display::paymentWaitScreen.setCallbacks([this] { this->leaveTopUp(); }, [this] { this->logoutReader(); });
}

bool Application::billingAvailable() const {
  return this->unlocked && !this->resourceList.billingCurrency.empty() &&
         this->cardAuthenticationData.username == this->resourceList.authenticatedUsername;
}

bool Application::canOpenBillingPage() const {
  return this->billingAvailable() && this->pendingUiAction.empty() && !this->waitingForResourceRefresh;
}

void Application::showBillingPage(BillingFlow::Page page, IScreen *screen) {
  this->billing.page = page;
  this->state = APPLICATION_STATE_TOP_UP;
  const std::string &name = this->cardAuthenticationData.displayName.empty() ? this->cardAuthenticationData.username
                                                                             : this->cardAuthenticationData.displayName;
  Display::balanceScreen.setUser(name);
  Display::billingTableScreen.setUser(name);
  Display::billingTableScreen.setCurrency(this->resourceList.billingCurrency);
  Display::transitionToScreen(screen);
}

// "My balance"

void Application::openBalance() {
  const auto from = this->billing.page;
  // From a top-up the way back was decided when the balance page opened first.
  if (from == BillingFlow::Page::None) {
    if (!this->canOpenBillingPage()) return;
    this->billing.balanceReturn = BillingFlow::Page::None;
  } else if (from == BillingFlow::Page::Prices || from == BillingFlow::Page::Cost) {
    this->billing.balanceReturn = from;
  }
  Display::balanceScreen.setTitle(Message::MyBalance);
  this->requestBalance();
  this->showBillingPage(BillingFlow::Page::Balance, &Display::balanceScreen);
}

void Application::requestBalance() {
  this->billing.balanceRequestedAt = stampNow();
  Display::balanceScreen.showLoading();
  this->api.requestBalance();
}

void Application::leaveBalance() {
  const auto back = this->billing.balanceReturn;
  if (back == BillingFlow::Page::None || !this->resourceIsSelected) return this->leaveTopUp();
  this->billing.balanceReturn = BillingFlow::Page::None;
  this->showBillingPage(back, &Display::billingTableScreen);
  if (back == BillingFlow::Page::Cost) this->refreshCostPage(true);
}

void Application::handleBalance(const API::BalanceResult &result) {
  this->billing.balanceRequestedAt = 0;
  if (result.error.empty()) this->billing.balance = result.balance;
  Display::balanceScreen.showBalance(result);
  const bool choosing = this->billing.page == BillingFlow::Page::Amounts || this->billing.page == BillingFlow::Page::Keypad;
  if (!choosing || !result.error.empty()) return;
  const Text line = Text::format(Message::BalanceLine, {BillingText::amount(result.balance)});
  Display::topUpAmountsScreen.setBalance(line);
  Display::topUpScreen.setBalance(line);
  if (result.topUpAvailable || this->billing.sendingAmount) return;
  // There is no terminal to pay at: the balance page says so, and why a refused start opened it.
  Display::balanceScreen.setTitle(this->billing.afterRefusedStart ? Message::InsufficientBalance : Message::MyBalance);
  this->showBillingPage(BillingFlow::Page::Balance, &Display::balanceScreen);
}

// Prices and running cost of the selected resource

void Application::openPrices() {
  if (!this->canOpenBillingPage() || !this->resourceIsSelected) return;
  this->requestPrices();
  this->showBillingPage(BillingFlow::Page::Prices, &Display::billingTableScreen);
}

void Application::requestPrices() {
  this->billing.pricesRequestedAt = stampNow();
  BillingText::Table loading;
  loading.title = Message::Prices;
  loading.resourceName = this->resourceNameOf(this->selectedResourceId);
  loading.placeholder = Message::LoadingAlt;
  Display::billingTableScreen.showTable(std::move(loading));
  this->api.requestPrices(this->selectedResourceId);
}

void Application::handlePrices(const API::PricesResult &result) {
  // Also behind the balance and the top-up opened from there: the way back leads to this table, which the cost shares.
  const auto page = this->billing.page;
  if (page != BillingFlow::Page::Prices && (page == BillingFlow::Page::Cost || this->billing.balanceReturn != BillingFlow::Page::Prices)) return;
  this->billing.pricesRequestedAt = 0;
  const std::string name = this->resourceNameOf(this->selectedResourceId);
  if (result.error.empty() && result.resourceId == this->selectedResourceId) {
    Display::billingTableScreen.showTable(BillingText::priceTable(name, result));
    return;
  }
  BillingText::Table failed;
  failed.title = Message::Prices;
  failed.resourceName = name;
  failed.placeholder = Message::NotAvailable;
  failed.retry = true;
  Display::billingTableScreen.showTable(std::move(failed));
}

void Application::openCost() {
  if (!this->canOpenBillingPage() || !this->ownSessionOfSelected()) return;
  this->showBillingPage(BillingFlow::Page::Cost, &Display::billingTableScreen);
  this->refreshCostPage(true);
}

// The details keep receiving the session's figures while this page covers them.
void Application::refreshCostPage(bool force) {
  bool fresh = false;
  const API::SessionCost *cost = Display::resourceDetailsScreen.sessionCost(fresh);
  const uint32_t stamp = cost ? Display::resourceDetailsScreen.usageStatsTime() : 0;
  const bool pending = !cost && Display::resourceDetailsScreen.costPending();
  if (!force && stamp == this->billing.costStamp && fresh == this->billing.costFresh && pending == this->billing.costPending) return;
  this->billing.costStamp = stamp;
  this->billing.costFresh = fresh;
  this->billing.costPending = pending;
  Display::billingTableScreen.showTable(
      BillingText::costTable(this->resourceNameOf(this->selectedResourceId), cost ? *cost : API::SessionCost{}, fresh, pending));
}

// Topping up

void Application::showInsufficientBalance(bool sumUpEnabled, bool returnToList) {
  if (sumUpEnabled) return this->openTopUp();
  if (!this->billingAvailable())
    return this->showStatus(StatusScreen::warning(Message::InsufficientBalance, FirmwareI18n::readerError("INSUFFICIENT_BALANCE")), returnToList);
  if (this->state == APPLICATION_STATE_TOP_UP) return;
  // Card payments are not set up, so there are no amounts to offer: the same page as without a terminal.
  this->billing.balanceReturn = BillingFlow::Page::None;
  Display::balanceScreen.setTitle(Message::InsufficientBalance);
  this->requestBalance();
  this->showBillingPage(BillingFlow::Page::Balance, &Display::balanceScreen);
}

void Application::openTopUp(bool keepAmount) {
  // A late balance error for a session that already ended has nobody to top up.
  if (!this->unlocked || this->state == APPLICATION_STATE_TOP_UP) return;
  if (this->billingAvailable()) return this->openTopUpAmounts(true);
  // An older server: whole euros on the keypad, and no word about the payment afterwards.
  if (!keepAmount) Display::topUpScreen.reset();
  Display::topUpScreen.configure({Message::InsufficientBalance, Message::YourBalanceIsTooLowForThisActionPleaseTopUpYourBalance,
                                  "\xE2\x82\xAC"});
  Display::topUpScreen.setBalance({});
  Display::topUpScreen.setCallbacks(
      [this](uint32_t euros) {
        if (this->state != APPLICATION_STATE_TOP_UP || !this->unlocked) return;
        this->leaveTopUp();
        this->api.requestBillingTopup(euros * 100);
        this->topUpPending = true;
        this->showStatus(StatusScreen::info(Message::TopUpStarted, Message::PleaseContinueAtThePaymentTerminal));
      },
      [this]() { this->leaveTopUp(); });
  this->state = APPLICATION_STATE_TOP_UP;
  Display::transitionToScreen(&Display::topUpScreen);
}

void Application::leaveTopUp() {
  if (this->state != APPLICATION_STATE_TOP_UP) return;
  this->endPaymentWait();
  this->billing.page = BillingFlow::Page::None;
  this->billing.sendingAmount = this->billing.firstRequestId = this->billing.lastRequestId = 0;
  if (this->resourceIsSelected) {
    this->state = APPLICATION_STATE_UNLOCKED;
    Display::transitionToScreen(&Display::resourceDetailsScreen);
  } else {
    this->state = APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED;
    Display::resourceListScreen.setAuthenticatedUser(this->cardAuthenticationData.username, this->cardAuthenticationData.displayName);
    Display::transitionToScreen(&Display::resourceListScreen);
  }
}

void Application::openTopUpAmounts(bool afterRefusedStart) {
  if (!this->billingAvailable()) return;
  this->billing.afterRefusedStart = afterRefusedStart;
  this->billing.sendingAmount = this->billing.firstRequestId = this->billing.lastRequestId = 0;
  Display::topUpAmountsScreen.configure({afterRefusedStart ? Message::InsufficientBalance : Message::TopUpBalance,
                                         afterRefusedStart ? Text(Message::TopUpToContinue) : Text(), this->resourceList.billingCurrency});
  // Nobody opened the balance page before a refused start, so the balance is not known yet.
  const Text balance = afterRefusedStart || this->billing.balance.empty()
                           ? Text()
                           : Text::format(Message::BalanceLine, {BillingText::amount(this->billing.balance)});
  Display::topUpAmountsScreen.setBalance(balance);
  Display::topUpScreen.setBalance(balance);
  if (balance.empty()) {
    this->billing.balanceReturn = BillingFlow::Page::None;
    this->requestBalance();
  }
  this->showBillingPage(BillingFlow::Page::Amounts, &Display::topUpAmountsScreen);
}

void Application::openTopUpKeypad() {
  Display::topUpScreen.reset();
  Display::topUpScreen.configure({Message::OtherAmount, Message::OtherAmountHint, this->resourceList.billingCurrency});
  Display::topUpScreen.setCallbacks([this](uint32_t amount) { this->sendTopUp(amount); },
                                    [this] { this->showBillingPage(BillingFlow::Page::Amounts, &Display::topUpAmountsScreen); });
  this->showBillingPage(BillingFlow::Page::Keypad, &Display::topUpScreen);
}

void Application::sendTopUp(uint32_t amount) {
  if (!this->billingAvailable() || this->billing.sendingAmount) return;
  if (this->billing.page != BillingFlow::Page::Amounts && this->billing.page != BillingFlow::Page::Keypad) return;
  this->billing.sendingAmount = amount;
  this->billing.sentAt = stampNow();
  if (this->billing.page == BillingFlow::Page::Keypad) Display::topUpScreen.setSending(true);
  else Display::topUpAmountsScreen.setSending(amount);
  this->billing.lastRequestId = this->api.startTopUp(amount);
  if (!this->billing.firstRequestId) this->billing.firstRequestId = this->billing.lastRequestId;
}

void Application::showTopUpError(const Text &text) {
  this->beeper.errorBeep();
  if (this->billing.page == BillingFlow::Page::Keypad) Display::topUpScreen.showError(text);
  else Display::topUpAmountsScreen.showError(this->billing.sendingAmount, text);
  this->billing.sendingAmount = 0;
}

void Application::handleTopUpStart(const API::TopUpStartResult &result) {
  if (this->billing.page != BillingFlow::Page::Amounts && this->billing.page != BillingFlow::Page::Keypad) return;
  if (!this->billing.firstRequestId || result.requestId < this->billing.firstRequestId || result.requestId > this->billing.lastRequestId) return;
  if (!result.error.empty()) {
    if (!this->billing.sendingAmount || result.requestId != this->billing.lastRequestId) return;
    const Text known = FirmwareI18n::knownReaderError(result.error);
    this->showTopUpError(known.empty() ? Text(Message::ErrorSumupTopupFailed) : known);
    return;
  }
  this->billing.sendingAmount = this->billing.firstRequestId = this->billing.lastRequestId = 0;
  this->billing.topUpId = result.topUpId;
  this->billing.waitingSince = millis();
  // Paying takes longer than the sign-out countdown: it stands still, for as long as this page waits.
  if (!this->billing.countdownPaused) this->beginActionPause();
  this->billing.countdownPaused = true;
  Display::paymentWaitScreen.configure(result.amount, result.terminal);
  this->showBillingPage(BillingFlow::Page::Waiting, &Display::paymentWaitScreen);
}

void Application::endPaymentWait() {
  if (!this->billing.countdownPaused) return;
  this->billing.countdownPaused = false;
  this->endActionPause();
}

void Application::handleTopUpOutcome(const API::TopUpOutcome &outcome) {
  // Paid after the person went back: the balance on screen is old.
  if (this->billing.page == BillingFlow::Page::Balance && outcome.paid) return this->requestBalance();
  const bool awaited = this->billing.page == BillingFlow::Page::Waiting || this->billing.page == BillingFlow::Page::Result;
  if (!awaited || !this->billing.topUpId || outcome.topUpId != this->billing.topUpId) return;
  this->billing.topUpId = 0;

  StatusScreen::Config config;
  config.buttonLabel = Message::Ok;
  config.onDismiss = [this] { this->leaveTopUp(); };
  if (outcome.paid) {
    const Text credited = Text::format(Message::AmountIsOnYourAccount, {BillingText::amount(outcome.amount)});
    config.variant = StatusScreen::Variant::Success;
    config.title = Message::ToppedUp;
    config.message = outcome.balance.empty()
                         ? credited
                         : Text::format(Message::Lines, {credited, Text::format(Message::NewBalance, {BillingText::amount(outcome.balance)})});
    config.buttonWidth = ResultLayout::WideButtonWidth;
    config.autoReturnMs = PAYMENT_RESULT_MS;
    config.countdown = false;
    this->billing.balance = outcome.balance;
  } else {
    this->beeper.errorBeep();
    config.variant = StatusScreen::Variant::Error;
    config.title = Message::NotPaid;
    config.message = Message::PaymentCancelledOrDeclined;
    config.buttonWidth = 145;
    config.secondaryLabel = Message::Ok;
    config.buttonLabel = Message::Again;
    config.onButton = [this] { this->openTopUpAmounts(this->billing.afterRefusedStart); };
  }
  this->showPaymentResult(std::move(config));
}

void Application::showPaymentStillOpen() {
  StatusScreen::Config config = StatusScreen::warning(Message::PaymentStillOpen, Message::PaymentWillAppear);
  config.buttonWidth = ResultLayout::WideButtonWidth;
  config.autoReturnMs = PAYMENT_RESULT_MS;
  config.countdown = false;
  config.onDismiss = [this] { this->leaveTopUp(); };
  // Nobody touched the reader for two minutes: the person has probably left.
  config.onTimeout = [this] { this->logoutReader(); };
  this->showPaymentResult(std::move(config));
}

void Application::showPaymentResult(StatusScreen::Config config) {
  this->endPaymentWait();
  this->restartSessionTimeout();
  this->billing.page = BillingFlow::Page::Result;
  Display::showStatus(std::move(config));
}

void Application::tickBilling() {
  const uint32_t now = millis();
  const uint32_t deadline = this->sessionDeadline(now);

  if (overdue(this->billing.balanceRequestedAt, ANSWER_TIMEOUT_MS)) {
    API::BalanceResult unanswered;
    unanswered.error = "TIMEOUT";
    this->handleBalance(unanswered);
  }
  if (overdue(this->billing.pricesRequestedAt, ANSWER_TIMEOUT_MS)) {
    this->billing.pricesRequestedAt = 0;
    API::PricesResult unanswered;
    unanswered.error = "TIMEOUT";
    this->handlePrices(unanswered);
  }

  switch (this->billing.page) {
  case BillingFlow::Page::Balance:
    Display::balanceScreen.setSessionDeadline(deadline);
    break;
  case BillingFlow::Page::Prices:
  case BillingFlow::Page::Cost:
    Display::billingTableScreen.setSessionDeadline(deadline);
    // The resource was removed, or the session ended elsewhere.
    if (this->billing.page == BillingFlow::Page::Prices ? !this->resourceIsSelected : !this->ownSessionOfSelected()) this->leaveTopUp();
    else if (this->billing.page == BillingFlow::Page::Cost) this->refreshCostPage(false);
    break;
  case BillingFlow::Page::Amounts:
  case BillingFlow::Page::Keypad:
    if (this->billing.sendingAmount && overdue(this->billing.sentAt, TOP_UP_START_TIMEOUT_MS))
      this->showTopUpError(Message::ErrorSumupTopupFailed);
    break;
  case BillingFlow::Page::Waiting: {
    const uint32_t waited = now - this->billing.waitingSince;
    if (waited >= PAYMENT_WAIT_MS) this->showPaymentStillOpen();
    // In steps of a percent: the bar redraws only when it moves.
    else Display::paymentWaitScreen.setRemaining(100 - static_cast<int32_t>(waited / (PAYMENT_WAIT_MS / 100)));
    break;
  }
  default:
    break;
  }
}

void Application::resetBilling(bool signedOut) {
  this->billing.login++;
  this->api.cancelBillingRequests();
  // An older server's top-up answer that arrives later belongs to the person who just left.
  this->topUpPending = false;
  this->billing.page = this->billing.balanceReturn = BillingFlow::Page::None;
  this->billing.balanceRequestedAt = this->billing.pricesRequestedAt = 0;
  this->billing.balance.clear();
  this->billing.afterRefusedStart = false;
  this->billing.sendingAmount = this->billing.firstRequestId = this->billing.lastRequestId = 0;
  this->billing.topUpId = 0;
  this->billing.costStamp = 0;
  if (this->billing.countdownPaused) this->endPaymentWait();
  Display::balanceScreen.clear();
  Display::billingTableScreen.clear();
  Display::paymentWaitScreen.configure("", "");
  Display::topUpAmountsScreen.setBalance({});
  Display::topUpScreen.reset();
  Display::topUpScreen.setBalance({});
  if (!signedOut) return;
  this->resourceList.forgetBilling();
  this->resourceListUpdated = true;
  Display::resourceDetailsScreen.forgetBilling();
}
#endif
