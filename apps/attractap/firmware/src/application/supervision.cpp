#include "supervision.hpp"

#ifdef HAS_LVGL_DISPLAY
#ifndef SUPERVISION_FLOW_TEST
#include "../platform.hpp"
#include "../display/display.hpp"
#endif
#include "../display/shared/deviceFailureText.hpp"
#include "../text/utf8_copy.hpp"

SupervisionFlow::SupervisionFlow(API &api, INfc &nfc, Beeper &beeper, Logger &logger,
                                 SupervisionScreen &screen)
    : api(api), nfc(nfc), beeper(beeper), logger(logger), screen(screen) {}

void SupervisionFlow::setup() {
    eventQueue = xQueueCreate(8, sizeof(Event));
    if (eventQueue == nullptr) {
        logger.error("Failed to create supervision event queue");
    }
}

void SupervisionFlow::resetActiveTransaction() {
    phase = Phase::Idle;
    webInitiated = false;
    cardDetected = cardVerified = cardRejected = false;
    terminalEvent = TerminalEvent::None;
    errorIsTerminal = hintReady = false;
    errorDwellMs = ERROR_DWELL_MS;
    cardUidLength = 0;
    activeDeadlineMs = 0;
    errorMessage.clear(); hintMessage.clear(); requesterName[0] = '\0';
}

void SupervisionFlow::clearPendingWebStart() {
    pendingWebStart = false;
    armedRequesterName[0] = '\0';
    armedResourceId = requestedAtMs = requestedTimeoutMs = 0;
}

void SupervisionFlow::enter(const char *requester, const FirmwareI18n::Text &hint, uint32_t now, uint32_t deadlineMs) {
    phase = Phase::WaitingForCard;
    cardDetected = cardVerified = cardRejected = false;
    terminalEvent = TerminalEvent::None;
    errorIsTerminal = hintReady = false;
    errorMessage.clear();
    phaseChangedAtMs = now;
    activeDeadlineMs = deadlineMs;
    copyUtf8(requesterName, requester, sizeof(requesterName));
    nfc.resetCardPresence();
    nfc.enableCardDetection();
    hintMessage = hint;
    renderScreen(SupervisionScreen::STATUS_WAITING);
    screen.armCancelGuard();
    Display::transitionToScreen(&screen);
}

void SupervisionFlow::beginReaderInitiated(const std::string &requester, uint32_t id, uint32_t estimateMinutes) {
    // Release a queued web transaction before the reader flow takes ownership.
    processEvents();
    if (pendingWebStart) {
        api.cancelSupervision();
    }
    clearPendingWebStart();
    if (eventQueue != nullptr) xQueueReset(eventQueue);
    clearOverflowEvents();
    resetActiveTransaction();
    resourceId = id;
    const uint32_t now = millis();
    enter(requester.c_str(), FirmwareI18n::Message::TapSupervisorCardOrApproveInTheAppWebInterface, now,
          now + TIMEOUT_MS);
    api.requestSupervision(resourceId, estimateMinutes);
}

void SupervisionFlow::armWebInitiated(const API::SupervisionStartCommand &command) {
    Event event = {};
    event.type = EventType::WebStart;
    event.resourceId = command.resourceId;
    event.timeoutMs = command.timeoutMs;
    event.receivedAtMs = millis();
    const std::string &shownRequester =
        command.requesterDisplayName.empty() ? command.requesterUsername : command.requesterDisplayName;
    copyUtf8(event.requesterName, shownRequester, sizeof(event.requesterName));
    enqueueEvent(event);
}

void SupervisionFlow::beginWebInitiated(uint32_t id, const char *requester, uint32_t deadlineMs) {
    webInitiated = true;
    resourceId = id;
    enter(requester, FirmwareI18n::Message::TapSupervisorCard, millis(), deadlineMs);
}

bool SupervisionFlow::takePendingWebStart(uint32_t now, bool readerBusy) {
    // Stop at the first start so terminal events queued after it are consumed
    // only after the flow has become active.
    processEvents(true);
    if (!pendingWebStart) return false;
    if (now - requestedAtMs > requestedTimeoutMs) {
        logger.debug("Ignoring supervision arm that outlived its request");
        clearPendingWebStart();
        return false;
    }
    if (readerBusy) {
        logger.debug("Reader is in use, releasing the supervision request");
        api.cancelSupervision();
        clearPendingWebStart();
        return false;
    }
    beginWebInitiated(armedResourceId, armedRequesterName, requestedAtMs + requestedTimeoutMs);
    clearPendingWebStart();
    return true;
}

void SupervisionFlow::onDisconnect() {
    resetActiveTransaction();
    clearPendingWebStart();
    if (eventQueue != nullptr) xQueueReset(eventQueue);
    clearOverflowEvents();
}
bool SupervisionFlow::active() const { return phase != Phase::Idle; }

void SupervisionFlow::onCardDetected(const uint8_t *uid, uint8_t uidLength) {
    Event event = {};
    event.type = EventType::CardDetected;
    event.cardUidLength = uidLength > sizeof(event.cardUid) ? sizeof(event.cardUid) : uidLength;
    memcpy(event.cardUid, uid, event.cardUidLength);
    enqueueEvent(event);
}

void SupervisionFlow::publishTerminalEvent(TerminalEvent event) {
    // Cancellation is an explicit local action and wins over concurrent
    // websocket outcomes until the transaction resets.
    if (event == TerminalEvent::Cancelled || terminalEvent == TerminalEvent::None) {
        terminalEvent = event;
    }
}

void SupervisionFlow::requestCancel() {
    Event event = {};
    event.type = EventType::Cancel;
    enqueueEvent(event);
}

void SupervisionFlow::onRequestResult(const API::SupervisionRequestResult &result) {
    Event event = {};
    event.type = EventType::RequestResult;
    event.success = result.success;
    strlcpy(event.error, result.error.c_str(), sizeof(event.error));
    const uint8_t count = result.supervisorCount < API::MAX_INTRODUCERS ? result.supervisorCount : API::MAX_INTRODUCERS;
    portENTER_CRITICAL(&overflowEventsMux);
    for (uint8_t i = 0; i < count; ++i) {
        const std::string &shown =
            result.supervisorDisplayNames[i].empty() ? result.supervisorNames[i] : result.supervisorDisplayNames[i];
        copyUtf8(supervisorNames[i], shown, sizeof(supervisorNames[i]));
    }
    supervisorNameCount = count;
    event.supervisorNamesSequence = ++supervisorNamesSequence;
    portEXIT_CRITICAL(&overflowEventsMux);
    enqueueEvent(event);
}

void SupervisionFlow::onCardAuthentication(const API::SupervisorCardAuthenticationResponse &response) {
    Event event = {};
    event.type = EventType::CardAuthentication;
    strlcpy(event.error, response.error.c_str(), sizeof(event.error));
    enqueueEvent(event);
}

void SupervisionFlow::onResolved(const API::SupervisionResolvedResult &result) {
    Event event = {};
    event.type = EventType::Resolved;
    event.success = result.success;
    strlcpy(event.error, result.error.c_str(), sizeof(event.error));
    event.failureKind = result.failureKind;
    enqueueEvent(event);
}

#endif

#ifdef HAS_LVGL_DISPLAY
#ifndef SUPERVISION_FLOW_TEST
#include "../platform.hpp"
#include "../display/display.hpp"
#endif

void SupervisionFlow::enqueueEvent(const Event &event) {
    if (eventQueue == nullptr) {
        logger.error("Unable to queue supervision event: queue unavailable");
        return;
    }

    if (xQueueSend(eventQueue, &event, 0) == pdPASS) return;

    // API callbacks run from the same loop that drains this queue. Never wait
    // here: retain the latest event of each kind for the next main-loop tick.
    uint8_t index = static_cast<uint8_t>(event.type);
    portENTER_CRITICAL(&overflowEventsMux);
    if (nextOverflowEventSequence == 0) {
        // Preserve arrival order across counter rollover before assigning the
        // next retained event.
        normalizeOverflowEventSequences();
    }
    overflowEvents[index] = event;
    hasOverflowEvent[index] = true;
    overflowEventSequence[index] = nextOverflowEventSequence++;
    portEXIT_CRITICAL(&overflowEventsMux);
    logger.error("Supervision event queue full; retaining overflow event");
}

void SupervisionFlow::clearOverflowEvents() {
    portENTER_CRITICAL(&overflowEventsMux);
    memset(hasOverflowEvent, 0, sizeof(hasOverflowEvent));
    nextOverflowEventSequence = 1;
    portEXIT_CRITICAL(&overflowEventsMux);
}

void SupervisionFlow::normalizeOverflowEventSequences() {
    bool normalized[static_cast<uint8_t>(EventType::Count)] = {};
    uint32_t nextSequence = 0;

    for (uint8_t count = 0; count < static_cast<uint8_t>(EventType::Count); ++count) {
        uint8_t oldestIndex = static_cast<uint8_t>(EventType::Count);
        for (uint8_t i = 0; i < static_cast<uint8_t>(EventType::Count); ++i) {
            if (hasOverflowEvent[i] && !normalized[i] &&
                (oldestIndex == static_cast<uint8_t>(EventType::Count) ||
                 overflowEventSequence[i] < overflowEventSequence[oldestIndex])) {
                oldestIndex = i;
            }
        }
        if (oldestIndex == static_cast<uint8_t>(EventType::Count)) break;
        overflowEventSequence[oldestIndex] = nextSequence++;
        normalized[oldestIndex] = true;
    }
    nextOverflowEventSequence = nextSequence;
}

bool SupervisionFlow::takeOverflowEvent(Event &event) {
    bool found = false;
    portENTER_CRITICAL(&overflowEventsMux);
    uint8_t oldestIndex = static_cast<uint8_t>(EventType::Count);
    for (uint8_t i = 0; i < static_cast<uint8_t>(EventType::Count); ++i) {
        if (hasOverflowEvent[i] &&
            (oldestIndex == static_cast<uint8_t>(EventType::Count) ||
             overflowEventSequence[i] < overflowEventSequence[oldestIndex])) {
            oldestIndex = i;
        }
    }
    if (oldestIndex != static_cast<uint8_t>(EventType::Count)) {
        event = overflowEvents[oldestIndex];
        hasOverflowEvent[oldestIndex] = false;
        found = true;
    }
    portEXIT_CRITICAL(&overflowEventsMux);
    return found;
}

void SupervisionFlow::processEvents(bool stopWhenWebStart) {
    if (eventQueue == nullptr) return;
    Event event = {};
    while (xQueueReceive(eventQueue, &event, 0) == pdPASS) {
        processEvent(event);
        if (stopWhenWebStart && event.type == EventType::WebStart) return;
    }
    while (takeOverflowEvent(event)) {
        processEvent(event);
        if (stopWhenWebStart && event.type == EventType::WebStart) return;
    }
}

void SupervisionFlow::processEvent(const Event &event) {
    switch (event.type) {
    case EventType::Cancel:
        if (phase != Phase::Idle && phase != Phase::Success &&
            !(phase == Phase::Error && errorIsTerminal)) {
            publishTerminalEvent(TerminalEvent::Cancelled);
        }
        break;
    case EventType::CardDetected:
        if (phase == Phase::WaitingForCard) {
            cardUidLength = event.cardUidLength;
            memcpy(cardUid, event.cardUid, cardUidLength);
            cardDetected = true;
        }
        break;
    case EventType::RequestResult: {
        if (phase == Phase::Idle || phase == Phase::Success || webInitiated) break;
        if (!event.success) {
            errorMessage = strcmp(event.error, "NO_SUPERVISORS_AVAILABLE") == 0
                                        ? FirmwareI18n::Message::NoSupervisorAvailable
                                        : FirmwareI18n::readerError(event.error);
            publishTerminalEvent(TerminalEvent::Failed);
            break;
        }
        showSupervisorNames(event);
        break;
    }
    case EventType::CardAuthentication:
        if (phase != Phase::RequestedAuth) break;
        if (event.error[0] != '\0') {
            errorMessage = strcmp(event.error, "SUPERVISOR_NOT_AUTHORIZED") == 0
                                        ? FirmwareI18n::Message::CardIsNotAuthorizedAsASupervisor
                                        : FirmwareI18n::readerError(event.error);
            cardRejected = true;
            break;
        }
        cardVerified = true;
        break;
    case EventType::Resolved:
        if (phase == Phase::Idle || phase == Phase::Success ||
            (phase == Phase::Error && errorIsTerminal)) break;
        if (event.success) {
            publishTerminalEvent(TerminalEvent::Resolved);
        } else if (strcmp(event.error, "START_DEVICE_FAILED") == 0) {
            errorMessage = FirmwareI18n::Message::SessionNotStarted;
            hintMessage = DeviceFailureText::notStarted(event.failureKind);
            errorDwellMs = DEVICE_FAILURE_DWELL_MS;
            publishTerminalEvent(TerminalEvent::Failed);
        } else {
            errorMessage = event.error[0] != '\0' ? FirmwareI18n::readerError(event.error)
                                                          : FirmwareI18n::Message::SupervisionDenied;
            publishTerminalEvent(TerminalEvent::Failed);
        }
        break;
    case EventType::WebStart:
        if (phase != Phase::Idle || pendingWebStart) {
            logger.debug("Ignoring duplicate supervision start");
            break;
        }
        copyUtf8(armedRequesterName, event.requesterName, sizeof(armedRequesterName));
        armedResourceId = event.resourceId;
        requestedAtMs = event.receivedAtMs;
        requestedTimeoutMs = event.timeoutMs > 0 ? event.timeoutMs : TIMEOUT_MS;
        pendingWebStart = true;
        break;
    case EventType::Count:
        break;
    }
}

void SupervisionFlow::showSupervisorNames(const Event &event) {
    // Copy the names out under the lock: building the text allocates, which a critical section must not.
    char names[API::MAX_INTRODUCERS][API::MAX_DISPLAY_NAME_LEN];
    portENTER_CRITICAL(&overflowEventsMux);
    const bool current = event.supervisorNamesSequence == supervisorNamesSequence;
    const uint8_t count = current ? supervisorNameCount : 0;
    if (count > 0) memcpy(names, supervisorNames, sizeof(names[0]) * count);
    portEXIT_CRITICAL(&overflowEventsMux);
    if (!current) return; // a newer RequestResult is queued and shows its own names

    hintMessage = FirmwareI18n::Message::TapSupervisorCardOrApproveInTheAppWebInterface;
    std::string joined;
    for (uint8_t i = 0; i < count; ++i) {
        if (i > 0) joined += ", ";
        joined += names[i];
    }
    if (!joined.empty()) hintMessage = FirmwareI18n::Text::format(FirmwareI18n::Message::Breadcrumb, {hintMessage, FirmwareI18n::Text::literal(joined)});
    hintReady = true;
}

#endif

#ifdef HAS_LVGL_DISPLAY
#ifndef SUPERVISION_FLOW_TEST
#include "../platform.hpp"
#include "../display/display.hpp"
#endif

void SupervisionFlow::showError(bool terminal, uint32_t now) {
    beeper.errorBeep();
    phase = Phase::Error;
    errorIsTerminal = terminal;
    phaseChangedAtMs = now;
    renderScreen(SupervisionScreen::STATUS_ERROR);
}

void SupervisionFlow::renderScreen(SupervisionScreen::Status status) {
    SupervisionScreen::View view;
    view.deadlineMs = activeDeadlineMs;
    view.requesterName = requesterName;
    view.statusMessage = errorMessage;
    view.supervisorHint = hintMessage;
    view.status = status;
    screen.render(view);
}

SupervisionFlow::Outcome SupervisionFlow::tick(uint32_t now) {
    processEvents();
    TerminalEvent event = terminalEvent;
    if (event == TerminalEvent::Cancelled) {
        terminalEvent = TerminalEvent::None;
        logger.debug("Supervision cancelled by user");
        api.cancelSupervision(); resetActiveTransaction(); return Outcome::ReturnToRouting;
    }
    if (hintReady) {
        hintReady = false;
        const auto status = phase == Phase::Error      ? SupervisionScreen::STATUS_ERROR
                            : phase == Phase::Success  ? SupervisionScreen::STATUS_SUCCESS
                            : phase == Phase::Starting ? SupervisionScreen::STATUS_VERIFYING
                                                       : SupervisionScreen::STATUS_WAITING;
        renderScreen(status);
    }
    if (event == TerminalEvent::Resolved) {
        // The server resolution settles the transaction. Discard card-path
        // events that raced it so a subsequent tick cannot replace success.
        terminalEvent = TerminalEvent::None;
        cardRejected = cardVerified = cardDetected = false;
        beeper.successBeep(); nfc.disableCardDetection();
        phase = Phase::Success; phaseChangedAtMs = now; renderScreen(SupervisionScreen::STATUS_SUCCESS); return Outcome::None;
    }
    if (event == TerminalEvent::Failed) {
        terminalEvent = TerminalEvent::None;
        cardRejected = cardVerified = cardDetected = false;
        showError(true, now);
        return Outcome::None;
    }
    if (cardRejected) { cardRejected = false; showError(false, now); return Outcome::None; }
    if (phase != Phase::Idle && phase != Phase::Success &&
        static_cast<int32_t>(now - activeDeadlineMs) > 0) {
        logger.error("Supervision timeout reached"); api.cancelSupervision(); resetActiveTransaction(); return Outcome::ReturnToRouting;
    }
    switch (phase) {
    case Phase::WaitingForCard:
        if (cardDetected) { cardDetected = false; nfc.disableCardDetection(); api.sendCardDetected("supervisor", cardUid, cardUidLength, resourceId); phase = Phase::RequestedAuth; phaseChangedAtMs = now; }
        break;
    case Phase::RequestedAuth:
        if (cardVerified) {
            cardVerified = false;
            beeper.successBeep();
            // The server checked the card and the supervisor's rights; a web-started flow is
            // approved by the server itself, a reader-started one now starts its session.
            if (webInitiated) { phase = Phase::Starting; phaseChangedAtMs = now; }
            else { resetActiveTransaction(); return Outcome::UnlockAndStartSession; }
        }
        break;
    case Phase::Success:
        if (now - phaseChangedAtMs > SUCCESS_DWELL_MS) { bool unlock = !webInitiated; resetActiveTransaction(); return unlock ? Outcome::Unlock : Outcome::ReturnToRouting; }
        break;
    case Phase::Error:
        if (now - phaseChangedAtMs > errorDwellMs) {
            if (errorIsTerminal) { resetActiveTransaction(); return Outcome::ReturnToRouting; }
            phase = Phase::WaitingForCard; cardDetected = false; nfc.resetCardPresence(); nfc.enableCardDetection(); renderScreen(SupervisionScreen::STATUS_WAITING);
        }
        break;
    default: break;
    }
    return Outcome::None;
}

#endif
