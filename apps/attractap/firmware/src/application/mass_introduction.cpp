// Mass introduction (ATT-1151): reader-side session state machine
// FEATURE: application-mass-introduction

#include "mass_introduction.hpp"

#ifdef HAS_LVGL_DISPLAY
#include "../platform.hpp"
#include "../display/display.hpp"
#include "../text/utf8_copy.hpp"
#include <cstring>
#include <string>

MassIntroductionFlow::MassIntroductionFlow(API &api, INfc &nfc, Beeper &beeper, Logger &logger,
                                           MassIntroductionScreen &screen)
    : api(api), nfc(nfc), beeper(beeper), logger(logger), screen(screen) {}

// --- Producers (any task) ------------------------------------------------------------------

void MassIntroductionFlow::onStart(const API::MassIntroductionStartCommand &command) {
    Event event = {};
    event.type = EventType::Start;
    event.remainingMs = command.remainingMs;
    event.receivedAtMs = millis();
    copyUtf8(event.sessionId, command.sessionId, sizeof(event.sessionId));
    copyUtf8(event.name, command.targetName, sizeof(event.name));
    copyUtf8(event.introducer, command.introducerDisplayName, sizeof(event.introducer));
    if (command.startedAtReader) here.offerStart(command);
    enqueue(event);
}

void MassIntroductionFlow::onResult(const API::MassIntroductionResult &result) {
    Event event = {};
    event.type = EventType::Result;
    event.success = result.success;
    event.alreadyIntroduced = result.alreadyIntroduced;
    event.participantCount = result.participantCount;
    copyUtf8(event.sessionId, result.sessionId, sizeof(event.sessionId));
    copyUtf8(event.name, result.displayName, sizeof(event.name));
    copyUtf8(event.code, result.error, sizeof(event.code));
    enqueue(event);
}

void MassIntroductionFlow::onUpdate(const API::MassIntroductionUpdate &update) {
    Event event = {};
    event.type = EventType::Update;
    event.alreadyIntroduced = update.alreadyIntroduced;
    event.participantCount = update.participantCount;
    copyUtf8(event.sessionId, update.sessionId, sizeof(event.sessionId));
    copyUtf8(event.name, update.displayName, sizeof(event.name));
    enqueue(event);
}

void MassIntroductionFlow::onEnd(const API::MassIntroductionEnd &end) {
    here.offerEnd(end);
    Event event = {};
    event.type = EventType::End;
    copyUtf8(event.sessionId, end.sessionId, sizeof(event.sessionId));
    copyUtf8(event.code, end.reason.empty() ? std::string("unknown") : end.reason, sizeof(event.code));
    enqueue(event);
}

void MassIntroductionFlow::onCardDetected(const uint8_t *uid, uint8_t uidLength) {
    Event event = {};
    event.type = EventType::CardDetected;
    event.uidLength = uidLength > sizeof(event.uid) ? sizeof(event.uid) : uidLength;
    memcpy(event.uid, uid, event.uidLength);
    enqueue(event);
}

void MassIntroductionFlow::requestCancel() {
    Event event = {};
    event.type = EventType::Cancel;
    enqueue(event);
}

void MassIntroductionFlow::enqueue(const Event &event) {
    bool queued = false;
    portENTER_CRITICAL(&queueMux);
    if (queueCount < QUEUE_CAPACITY) {
        queue[(queueHead + queueCount) % QUEUE_CAPACITY] = event;
        ++queueCount;
        queued = true;
    }
    portEXIT_CRITICAL(&queueMux);
    // Never wait here: the websocket task must keep draining. A lost reply is recovered by the
    // per-card response timeout, a lost end by the local countdown.
    if (!queued) logger.error("Mass introduction event queue full; dropping event");
}

bool MassIntroductionFlow::dequeue(Event &event) {
    bool found = false;
    portENTER_CRITICAL(&queueMux);
    if (queueCount > 0) {
        event = queue[queueHead];
        queueHead = (queueHead + 1) % QUEUE_CAPACITY;
        --queueCount;
        found = true;
    }
    portEXIT_CRITICAL(&queueMux);
    return found;
}

// --- Main loop -----------------------------------------------------------------------------

bool MassIntroductionFlow::startArrived(uint32_t now, uint32_t requestId) {
    processEvents(now);
    return requestId && pendingStart && pendingStartedHere && pendingStartedHere->requestId == requestId;
}

bool MassIntroductionFlow::takePendingStart(uint32_t now, bool readerBusy, uint32_t requestId) {
    processEvents(now);
    if (!pendingStart) return false;
    if (pendingStartedHere && pendingStartedHere->requestId != requestId) {
        refuse(pendingSessionId, "nobody waits for it");
        clearPendingStart();
        return false;
    }
    if (readerBusy) {
        refuse(pendingSessionId, "busy");
        clearPendingStart();
        return false;
    }
    if (now - pendingReceivedAtMs >= pendingRemainingMs) {
        refuse(pendingSessionId, "expired");
        clearPendingStart();
        return false;
    }
    enter(now);
    clearPendingStart();
    return true;
}

MassIntroductionFlow::Outcome MassIntroductionFlow::tick(uint32_t now) {
    processEvents(now);
    if (leftFlow || phase == Phase::Idle) {
        leftFlow = false;
        return Outcome::ReturnToRouting;
    }
    if (phase == Phase::Finishing) {
        // The server's summary; without it this reader's own. The request may have got lost: it is sent again here
        // and when the summary closes, or the phones could go on joining.
        if (now - phaseChangedAtMs >= END_WAIT_MS) {
            api.finishMassIntroduction(sessionId);
            showSummary("", now);
        }
        return Outcome::None;
    }
    if (phase == Phase::Summary) {
        if (now - phaseChangedAtMs < SUMMARY_MS) return Outcome::None;
        leave("summary-closed", !endedByServer);
        return Outcome::ReturnToRouting;
    }
    if (static_cast<int32_t>(now - deadlineMs) >= 0) {
        if (startedHere) {
            // The server ends it at the same moment and says who took part.
            timeUp = true;
            finish(now, false);
            return Outcome::None;
        }
        // The server expires the session at the same moment; the cancel only keeps it consistent
        // if this clock ran slightly ahead.
        leave("timeout", true);
        return Outcome::ReturnToRouting;
    }

    switch (phase) {
    case Phase::WaitingForCard:
    case Phase::ShowingResult:
        if (cardDetected) {
            cardDetected = false;
            const bool repeated = cardUidLength == lastCardUidLength &&
                                  memcmp(cardUid, lastCardUid, cardUidLength) == 0 &&
                                  now - lastCardHandledAtMs < REPEAT_GUARD_MS;
            if (repeated) {
                logger.debug("MassIntroduction: ignoring repeated card");
            } else {
                beginCard(now);
                break;
            }
        }
        // A result stays readable for a moment; the next card may cut it short.
        if (phase == Phase::ShowingResult && now - phaseChangedAtMs >= RESULT_DWELL_MS) {
            phase = Phase::WaitingForCard;
            phaseChangedAtMs = now;
            statusMessage.clear();
            render(MassIntroductionScreen::STATUS_WAITING);
        }
        break;
    case Phase::AwaitingResult:
        if (now - phaseChangedAtMs > RESPONSE_TIMEOUT_MS) {
            logger.error("MassIntroduction: no server response for card");
            showResult(MassIntroductionScreen::STATUS_ERROR, FirmwareI18n::Message::MassIntroductionNoResponse, now);
        }
        break;
    case Phase::Finishing:
    case Phase::Summary:
    case Phase::Idle:
        break;
    }
    return Outcome::None;
}

void MassIntroductionFlow::preempt(uint32_t now) {
    processEvents(now);
    if (pendingStart) {
        refuse(pendingSessionId, "firmware-update");
        clearPendingStart();
    }
    if (active()) leave("firmware-update", true);
    leftFlow = false;
}

void MassIntroductionFlow::onDisconnect() {
    portENTER_CRITICAL(&queueMux);
    queueHead = queueCount = 0;
    portEXIT_CRITICAL(&queueMux);
    clearPendingStart();
    if (active()) leave("disconnected", false);
    leftFlow = false;
}

void MassIntroductionFlow::processEvents(uint32_t now) {
    Event event = {};
    while (dequeue(event)) processEvent(event, now);
}

bool MassIntroductionFlow::isActiveSession(const char *id) const {
    return phase != Phase::Idle && strcmp(id, sessionId) == 0;
}

void MassIntroductionFlow::processEvent(const Event &event, uint32_t now) {
    switch (event.type) {
    case EventType::Start:
        handleStart(event);
        break;
    case EventType::CardDetected:
        if (phase == Phase::WaitingForCard || phase == Phase::ShowingResult) {
            cardUidLength = event.uidLength;
            memcpy(cardUid, event.uid, cardUidLength);
            cardDetected = true;
        }
        break;
    case EventType::Result:
        if (phase == Phase::AwaitingResult && isActiveSession(event.sessionId)) handleResult(event, now);
        break;
    case EventType::Update:
        if (isActiveSession(event.sessionId)) handleUpdate(event, now);
        break;
    case EventType::End:
        if (pendingStart && strcmp(event.sessionId, pendingSessionId) == 0) {
            logger.infof("MassIntroduction: ended reason=%s session=%s before it was shown", event.code, event.sessionId);
            clearPendingStart();
        } else if (isActiveSession(event.sessionId)) {
            endedByServer = true;
            if (!startedHere) leave(event.code, false);
            else if (phase != Phase::Summary) showSummary(event.code, now);
        }
        break;
    case EventType::Cancel:
        if (phase == Phase::Summary) leave("summary-closed", !endedByServer);
        else if (startedHere && phase != Phase::Finishing) finish(now, true);
        else if (active() && !startedHere) leave("reader-cancel", true);
        break;
    }
}

void MassIntroductionFlow::handleStart(const Event &event) {
    if (event.sessionId[0] == '\0') {
        logger.error("MassIntroduction: ignoring start without session id");
        return;
    }
    if (isActiveSession(event.sessionId) ||
        (pendingStart && strcmp(event.sessionId, pendingSessionId) == 0)) {
        logger.debug("MassIntroduction: ignoring duplicate start");
        return;
    }
    if (active()) {
        refuse(event.sessionId, "busy");
        return;
    }
    if (event.remainingMs == 0) {
        refuse(event.sessionId, "expired");
        return;
    }
    // The server is authoritative: a newer arm replaces one this reader has not shown yet.
    if (pendingStart) refuse(pendingSessionId, "superseded");
    pendingStart = true;
    pendingStartedHere = here.takeStart(event.sessionId);
    strlcpy(pendingSessionId, event.sessionId, sizeof(pendingSessionId));
    strlcpy(pendingTargetName, event.name, sizeof(pendingTargetName));
    strlcpy(pendingIntroducer, event.introducer, sizeof(pendingIntroducer));
    pendingReceivedAtMs = event.receivedAtMs;
    pendingRemainingMs = event.remainingMs;
}

void MassIntroductionFlow::handleResult(const Event &event, uint32_t now) {
    if (!event.success) {
        logger.infof("MassIntroduction: card rejected error=%s", event.code);
        FirmwareI18n::Text message = FirmwareI18n::Message::ErrorMassIntroductionFailed;
        // Started here: the same words as when one person is introduced at this reader.
        if (event.code[0] != '\0') message = startedHere ? FirmwareI18n::cardRefusal(event.code) : FirmwareI18n::readerError(event.code);
        showResult(MassIntroductionScreen::STATUS_ERROR, message, now);
        return;
    }
    if (event.name[0] != '\0') strlcpy(participantName, event.name, sizeof(participantName));
    participantCount = event.participantCount;
    here.add(participantName, event.alreadyIntroduced, participantCount);
    memcpy(lastCardUid, cardUid, cardUidLength);
    lastCardUidLength = cardUidLength;
    lastCardHandledAtMs = now;
    logger.infof("MassIntroduction: introduced user=%s already=%d count=%u", participantName,
                 event.alreadyIntroduced ? 1 : 0, static_cast<unsigned>(participantCount));
    showResult(event.alreadyIntroduced ? MassIntroductionScreen::STATUS_ALREADY_INTRODUCED
                                       : MassIntroductionScreen::STATUS_INTRODUCED,
               FirmwareI18n::Text(), now);
}

// Somebody joined with their phone. A card being checked keeps the status line; the count goes up anyway.
void MassIntroductionFlow::handleUpdate(const Event &event, uint32_t now) {
    if (phase == Phase::Finishing || phase == Phase::Summary) return; // the summary names them
    participantCount = event.participantCount;
    here.add(event.name, event.alreadyIntroduced, participantCount);
    if (phase == Phase::AwaitingResult) return render(MassIntroductionScreen::STATUS_VERIFYING);
    strlcpy(participantName, event.name, sizeof(participantName));
    showResult(event.alreadyIntroduced ? MassIntroductionScreen::STATUS_ALREADY_INTRODUCED
                                       : MassIntroductionScreen::STATUS_INTRODUCED,
               FirmwareI18n::Text(), now);
}

void MassIntroductionFlow::finish(uint32_t now, bool askServer) {
    nfc.disableCardDetection();
    if (askServer) api.finishMassIntroduction(sessionId);
    phase = Phase::Finishing;
    phaseChangedAtMs = now;
    screen.showEnding();
}

void MassIntroductionFlow::showSummary(const char *reason, uint32_t now) {
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;
    logger.infof("MassIntroduction: ended reason=%s session=%s introduced=%u", reason, sessionId,
                 static_cast<unsigned>(participantCount));
    nfc.disableCardDetection();
    here.takeSummary(sessionId);
    timeUp = timeUp || strcmp(reason, "expired") == 0;
    phase = Phase::Summary;
    phaseChangedAtMs = now;
    const Text title = timeUp ? Message::MassIntroductionTimeUp : Message::MassIntroductionEnded;
    if (strcmp(reason, "revoked") == 0) {
        beeper.errorBeep();
        showSummaryStatus(title, Text::format(Message::MassIntroductionRevoked,
                                              {FirmwareI18n::Text::literal(introducerName), FirmwareI18n::Text::literal(targetName)}), true);
    } else if (here.count == 0) {
        showSummaryStatus(title, Message::NobodyWasIntroduced, false);
    } else {
        MassIntroductionScreen::Summary summary;
        summary.title = title;
        summary.targetName = targetName;
        summary.timeUp = timeUp;
        for (const auto &participant : here.names)
            summary.names.push_back({participant.displayName, participant.alreadyIntroduced});
        summary.count = here.count;
        screen.showSummary(std::move(summary));
    }
}

void MassIntroductionFlow::showSummaryStatus(const FirmwareI18n::Text &title, const FirmwareI18n::Text &message, bool failure) {
    StatusScreen::Config config = failure ? StatusScreen::failure(title, message) : StatusScreen::info(title, message);
    if (!failure) config.buttonLabel = FirmwareI18n::Message::Finished;
    config.button = true;
    config.autoReturnMs = 0; // SUMMARY_MS
    config.onButton = [this] { requestCancel(); };
    config.onDismiss = config.onButton;
    Display::showStatus(std::move(config));
}

void MassIntroductionFlow::refuse(const char *id, const char *reason) {
    logger.infof("MassIntroduction: refused session=%s reason=%s", id, reason);
    api.cancelMassIntroduction(id);
}

void MassIntroductionFlow::clearPendingStart() {
    pendingStart = false;
    pendingStartedHere.reset();
    pendingSessionId[0] = pendingTargetName[0] = pendingIntroducer[0] = '\0';
    pendingReceivedAtMs = pendingRemainingMs = 0;
}

void MassIntroductionFlow::enter(uint32_t now) {
    strlcpy(sessionId, pendingSessionId, sizeof(sessionId));
    strlcpy(targetName, pendingTargetName, sizeof(targetName));
    strlcpy(introducerName, pendingIntroducer, sizeof(introducerName));
    // Count from arrival, so time spent waiting for the main loop is not added on top.
    durationMs = pendingRemainingMs;
    deadlineMs = pendingReceivedAtMs + pendingRemainingMs;
    startedHere = pendingStartedHere;
    here.begin();
    timeUp = endedByServer = false;
    participantCount = 0;
    participantName[0] = '\0';
    cardDetected = false;
    lastCardUidLength = 0;
    statusMessage.clear();
    phase = Phase::WaitingForCard;
    phaseChangedAtMs = now;
    leftFlow = false;
    logger.infof("MassIntroduction: started session=%s remainingMs=%u", sessionId,
                 static_cast<unsigned>(deadlineMs - now));
    render(MassIntroductionScreen::STATUS_WAITING);
    screen.armCancelGuard();
    Display::transitionToScreen(&screen);
    // No presence reset: a card already lying on the reader must be tapped deliberately.
    nfc.enableCardDetection();
}

void MassIntroductionFlow::leave(const char *reason, bool notifyServer) {
    logger.infof("MassIntroduction: ended reason=%s session=%s introduced=%u", reason, sessionId,
                 static_cast<unsigned>(participantCount));
    if (notifyServer && startedHere) api.finishMassIntroduction(sessionId); // nobody else could end it
    else if (notifyServer) api.cancelMassIntroduction(sessionId);
    phase = Phase::Idle;
    startedHere.reset();
    leftFlow = true;
    cardDetected = false;
    sessionId[0] = targetName[0] = introducerName[0] = participantName[0] = '\0';
    statusMessage.clear();
}

void MassIntroductionFlow::beginCard(uint32_t now) {
    logger.infof("MassIntroduction: card uid=%s", hexToString(cardUid, cardUidLength).c_str());
    nfc.disableCardDetection();
    // The server authenticates the card through the relay and answers with the result.
    api.sendCardDetected("mass-introduction", cardUid, cardUidLength, 0, sessionId);
    phase = Phase::AwaitingResult;
    phaseChangedAtMs = now;
    participantName[0] = '\0';
    statusMessage.clear();
    render(MassIntroductionScreen::STATUS_VERIFYING);
}

void MassIntroductionFlow::showResult(MassIntroductionScreen::Status result, const FirmwareI18n::Text &message,
                                      uint32_t now) {
    if (result == MassIntroductionScreen::STATUS_ERROR) beeper.errorBeep();
    else beeper.successBeep();
    phase = Phase::ShowingResult;
    phaseChangedAtMs = now;
    statusMessage = message;
    render(result);
    // Presence is not reset: the card still lying on the reader is not read again until it is
    // lifted, while the next person's card is picked up straight away.
    nfc.enableCardDetection();
}

void MassIntroductionFlow::render(MassIntroductionScreen::Status status) {
    MassIntroductionScreen::View view;
    view.deadlineMs = deadlineMs;
    view.durationMs = durationMs;
    view.targetName = targetName;
    view.introducerName = introducerName;
    view.participantName = participantName;
    view.participantCount = participantCount;
    view.statusMessage = statusMessage;
    view.status = status;
    view.startedHere = startedHere;
    view.receivedAtMs = deadlineMs - durationMs;
    screen.render(view);
}

#endif
