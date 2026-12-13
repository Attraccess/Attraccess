#pragma once

#include <atomic>
#include <cstdint>
#include <string>

#include "reader_flow_host.hpp"
#include "../beeper/beeper.hpp"
#include "../display/messages.hpp"
#include "../logger/logger.hpp"
#include "../rfid/rfid_contract.hpp"

#include "freertos/FreeRTOS.h"

#ifdef HAS_LVGL_DISPLAY
// Introductions at the reader (ATT-1568): a signed-in person asks for one, or an introducer gives one by card or
// starts a mass introduction. The server decides everything; this only leads through the screens. Everything but
// onCard() and wantsCard() runs with the LVGL lock held.
class IntroductionFlow
{
public:
    IntroductionFlow(API &api, INfc &nfc, Beeper &beeper, Logger &logger, ReaderFlowHost &host)
        : api(api), nfc(nfc), beeper(beeper), logger(logger), host(host) {}

    void openRequest(uint32_t resourceId);
    void openGrant(uint32_t resourceId);
    void openMassStart(uint32_t resourceId);

    void onReply(const API::IntroductionReply &reply);
    void tick(uint32_t now);
    // Sign-out or lost connection: forgets everything, also an unsent message.
    void reset();

    // NFC callback: the card of the person to introduce is expected now.
    bool wantsCard() const { return cardWanted; }
    void onCard(const uint8_t *uid, uint8_t uidLength);
    // The sign-out waits longer than the minute the reader waits for a card.
    bool waitsForCard() const { return step == Step::Tap; }

    // The mass introduction this reader asked for, 0 without one. Its start signs the introducer out.
    uint32_t pendingMassStart() const { return step == Step::StartingMass ? requestId : 0; }

private:
    enum class Step : uint8_t
    {
        Idle,
        Compose,
        EditMessage,
        SendingRequest,
        Tap,
        CheckingCard,
        ConfirmGrant,
        SavingGrant,
        ChooseMassTarget,
        StartingMass,
        Result,
    };
    static constexpr uint32_t ReplyTimeoutMs = 20000;
    static constexpr uint32_t CardWaitMs = 60000;

    API &api;
    INfc &nfc;
    Beeper &beeper;
    Logger &logger;
    ReaderFlowHost &host;

    Step step = Step::Idle;
    uint32_t stepStartedAt = 0;
    uint32_t requestId = 0; // of the request or the card being checked
    uint32_t resourceId = 0;
    std::string resourceName;
    uint32_t groupId = 0;
    bool paused = false;

    // A changed message survives a failed request until it is sent, dropped or the person signs out.
    std::string draft;
    std::string draftUser;
    uint32_t draftResourceId = 0;
    // Stays the same while one request is tried again: a message whose answer was lost is not sent twice.
    uint32_t requestAttempt = 0;

    std::string grantId;
    std::string personName;

    // Written by the NFC callback, read by tick().
    std::atomic<bool> cardWanted{false};
    portMUX_TYPE cardMux = portMUX_INITIALIZER_UNLOCKED;
    bool cardPresent = false;
    uint8_t cardUid[7] = {0};
    uint8_t cardUidLength = 0;

    bool begin(uint32_t resourceId);
    void enter(Step next);
    bool screenIsOurs() const;
    void stop();
    void leave();
    // Out of what was opened from "Manage" without a result.
    void backToManage();
    void discardRequest();
    void showResult(StatusScreen::Config config);
    void waitForServer(Step next, uint32_t id);
    void onNoAnswer();

    FirmwareI18n::Text resourceText() const;
    FirmwareI18n::Text targetText() const;
    std::string message() const;
    void showCompose();
    void editMessage();
    void sendRequest();
    void onRequestReply(const API::IntroductionReply &reply);
    void showRequestFailure(const FirmwareI18n::Text &reason);

    void waitForCard(const FirmwareI18n::Text &notice = FirmwareI18n::Text());
    void stopWaitingForCard();
    void onCardReply(const API::IntroductionReply &reply);
    void showGrantConfirm();
    void saveGrant(uint32_t group);
    void onGrantReply(const API::IntroductionReply &reply);
    void showGrantFailure(const FirmwareI18n::Text &reason);
    void showGrantResult(FirmwareI18n::Message title, FirmwareI18n::Message sentence);

    void showMassTarget();
    void startMass(uint32_t group);
    void onMassReply(const API::IntroductionReply &reply);
    void showMassFailure(const FirmwareI18n::Text &reason);

    void showNotAllowed();
    static bool resourceGone(const API::IntroductionReply &reply);
    void showResourceGone(FirmwareI18n::Message title);
    void configureTarget(bool grant);
};
#endif
