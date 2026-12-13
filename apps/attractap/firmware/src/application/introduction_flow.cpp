// Asking for, giving and starting introductions at the reader (ATT-1568): which screen follows which answer.
// FEATURE: application-introductions

#include "introduction_flow.hpp"

#ifdef HAS_LVGL_DISPLAY
#include "../display/display.hpp"
#include "../display/fonts/attractap_fonts.hpp"
#include "../display/shared/screenChrome.hpp"
#include "../display/shared/textFit.hpp"
#include "../platform.hpp"
#include "../state/state.hpp"
#include <cstring>

using FirmwareI18n::Message;
using FirmwareI18n::Text;
using Reply = API::IntroductionReply;

// --- Shared -------------------------------------------------------------------------------------

bool IntroductionFlow::begin(uint32_t id)
{
    const API::ResourceBrief *resource = host.flowResource(id);
    if (!resource) return false;
    resourceId = id;
    resourceName = resource->name;
    groupId = requestAttempt = 0;
    grantId.clear();
    personName.clear();
    return true;
}

void IntroductionFlow::enter(Step next)
{
    step = next;
    stepStartedAt = millis();
}

bool IntroductionFlow::screenIsOurs() const
{
    switch (step)
    {
    case Step::Idle: return true;
    case Step::Compose:
    case Step::SendingRequest: return Display::isActive(&Display::introductionRequestScreen);
    case Step::EditMessage: return Display::isActive(&Display::maintenanceReasonScreen);
    case Step::Tap:
    case Step::CheckingCard: return Display::isActive(&Display::introductionTapScreen);
    case Step::ConfirmGrant:
    case Step::SavingGrant:
    case Step::ChooseMassTarget:
    case Step::StartingMass: return Display::isActive(&Display::introductionTargetScreen);
    case Step::Result: return Display::isActive(&Display::statusScreen);
    }
    return false;
}

void IntroductionFlow::reset()
{
    stop();
    resourceId = groupId = requestAttempt = 0;
    grantId.clear();
    personName.clear();
    draft.clear();
    draftUser.clear();
    draftResourceId = 0;
}

// Nothing goes on: no card is expected or talked to, no answer is waited for.
void IntroductionFlow::stop()
{
    if (step == Step::CheckingCard)
    {
        host.dropCardConversation();
        nfc.enableCardDetection();
    }
    stopWaitingForCard();
    if (paused) host.resumeSignOut();
    paused = false;
    requestId = 0;
    enter(Step::Idle);
}

void IntroductionFlow::leave()
{
    stop();
    host.leaveFlow();
}

void IntroductionFlow::backToManage()
{
    stop();
    host.leaveFlowToManage();
}

void IntroductionFlow::discardRequest()
{
    draft.clear();
    leave();
}

void IntroductionFlow::showResult(StatusScreen::Config config)
{
    enter(Step::Result);
    host.restartSignOut();
    if (!config.onButton) config.onButton = [this] { leave(); };
    config.onDismiss = config.onButton;
    host.showFlowStatus(std::move(config));
}

void IntroductionFlow::waitForServer(Step next, uint32_t id)
{
    enter(next);
    requestId = id;
    if (!paused) host.pauseSignOut();
    paused = true;
    // Not even sent: no reason to wait for an answer.
    if (!id) onNoAnswer();
}

void IntroductionFlow::onReply(const Reply &reply)
{
    const bool expected = (step == Step::SendingRequest && reply.kind == Reply::Kind::Request) ||
                          (step == Step::CheckingCard && reply.kind == Reply::Kind::GrantCard) ||
                          (step == Step::SavingGrant && reply.kind == Reply::Kind::GrantConfirm) ||
                          (step == Step::StartingMass && reply.kind == Reply::Kind::MassStart);
    const uint32_t id = reply.kind == Reply::Kind::GrantCard ? reply.detectionId : reply.requestId;
    if (!expected || id != requestId)
    {
        // Of a request that was given up. It was sent after all: the details say so.
        if (reply.kind == Reply::Kind::Request && reply.success) host.refreshResources();
        return;
    }
    if (reply.kind == Reply::Kind::MassStart && reply.success) return; // the start itself follows
    host.resumeSignOut();
    paused = false;
    if (reply.kind == Reply::Kind::Request) onRequestReply(reply);
    else if (reply.kind == Reply::Kind::GrantCard) onCardReply(reply);
    else if (reply.kind == Reply::Kind::GrantConfirm) onGrantReply(reply);
    else onMassReply(reply);
}

void IntroductionFlow::onNoAnswer()
{
    if (paused) host.resumeSignOut();
    paused = false;
    const Step waited = step;
    logger.error("Introduction: no answer from the server");
    beeper.errorBeep();
    if (waited == Step::SendingRequest)
    {
        showRequestFailure(Message::NoAnswerMessageKept);
        host.refreshResources(); // it may have arrived after all
    }
    else if (waited == Step::CheckingCard)
    {
        host.dropCardConversation();
        waitForCard(Message::NoServerAnswer);
    }
    else if (waited == Step::SavingGrant) showGrantFailure(Message::NoServerAnswer);
    else if (waited == Step::StartingMass) showMassFailure(Message::NoServerAnswer);
}

void IntroductionFlow::tick(uint32_t now)
{
    if (step == Step::Idle) return;
    if (!screenIsOurs())
    {
        // Another screen took over (settings, network status): nothing of this flow goes on behind it.
        stop();
        return;
    }
    if (paused)
    {
        if (now - stepStartedAt >= ReplyTimeoutMs) onNoAnswer();
        return;
    }
    if (step != Step::Tap) return;
    uint8_t uid[sizeof(cardUid)];
    uint8_t length = 0;
    portENTER_CRITICAL(&cardMux);
    if (cardPresent)
    {
        length = cardUidLength;
        memcpy(uid, cardUid, length);
        cardPresent = false;
    }
    portEXIT_CRITICAL(&cardMux);
    if (length)
    {
        stopWaitingForCard();
        // The server talks to the card; nothing else may probe it meanwhile.
        nfc.disableCardDetection();
        Display::introductionTapScreen.showChecking();
        // The minute for getting the card out is over: what is left of it must not count against the shorter time.
        host.restartSignOut();
        waitForServer(Step::CheckingCard, api.sendIntroductionGrantCard(resourceId, uid, length));
    }
    else if (now - stepStartedAt >= CardWaitMs) backToManage();
}

void IntroductionFlow::onCard(const uint8_t *uid, uint8_t uidLength)
{
    portENTER_CRITICAL(&cardMux);
    cardUidLength = uidLength > sizeof(cardUid) ? sizeof(cardUid) : uidLength;
    memcpy(cardUid, uid, cardUidLength);
    cardPresent = true;
    portEXIT_CRITICAL(&cardMux);
}

Text IntroductionFlow::resourceText() const
{
    return FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */;
}

// The chosen group's name, or the resource.
Text IntroductionFlow::targetText() const
{
    const API::ResourceBrief *resource = host.flowResource(resourceId);
    if (groupId && resource)
        for (const auto &group : resource->introductionManagement.groups)
            if (group.id == groupId) return FirmwareI18n::Text::literal(group.name) /* i18n-data: Server-supplied group name; preserve exact contents. */;
    return resourceText();
}

void IntroductionFlow::showNotAllowed()
{
    beeper.errorBeep();
    host.refreshResources(); // the entries that no longer apply go away
    showResult(StatusScreen::failure(Message::NoPermission, Text::format(Message::MayNotIntroduceTo, {targetText()})));
}

// Removed, or no longer at this reader: trying again cannot help.
bool IntroductionFlow::resourceGone(const Reply &reply)
{
    return reply.error == "RESOURCE_NOT_FOUND" || reply.error == "RESOURCE_NOT_ASSOCIATED_WITH_READER";
}

void IntroductionFlow::showResourceGone(Message title)
{
    beeper.errorBeep();
    host.refreshResources();
    showResult(StatusScreen::failure(title, Message::ResourceNoLongerAvailable));
}

void IntroductionFlow::configureTarget(bool grant)
{
    IntroductionTargetScreen::Config config;
    if (const API::ResourceBrief *resource = host.flowResource(resourceId))
        for (const auto &group : resource->introductionManagement.groups)
            config.groups.push_back({group.id, group.name, group.resourceCount});
    config.resourceName = resourceName;
    config.selectedGroupId = groupId;
    config.title = grant ? Message::GrantIntroduction : Message::MassIntroduction;
    config.subtitle = grant ? resourceText() : Text(Message::MassIntroductionSubtitle);
    config.onBack = [this] { backToManage(); };
    if (grant)
    {
        config.personName = personName;
        config.secondaryLabel = Message::OtherCard;
        config.onSecondary = [this] { waitForCard(); };
        config.primaryLabel = Message::GrantIntroduction;
        config.onPrimary = [this](uint32_t group) { saveGrant(group); };
    }
    else
    {
        config.note = Message::MassIntroductionNote;
        config.primaryLabel = Message::StartMassIntroduction;
        config.onPrimary = [this](uint32_t group) { startMass(group); };
    }
    Display::introductionTargetScreen.configure(std::move(config));
    if (!Display::isActive(&Display::introductionTargetScreen)) Display::transitionToScreen(&Display::introductionTargetScreen);
}

// --- Asking for an introduction -----------------------------------------------------------------

void IntroductionFlow::openRequest(uint32_t id)
{
    if (!begin(id)) return;
    if (draftResourceId != resourceId || draftUser != host.flowUsername()) draft.clear();
    showCompose();
}

std::string IntroductionFlow::message() const
{
    if (!draft.empty()) return draft;
    return Text::format(Message::IntroductionMessageDefault, {resourceText()}).render(State::getActiveLanguage());
}

void IntroductionFlow::showCompose()
{
    const API::ResourceBrief *resource = host.flowResource(resourceId);
    if (!resource) return leave();
    const auto &request = resource->introductionRequest;
    IntroductionRequestScreen::Config config;
    config.resourceName = resourceName;
    config.receivers = request.receivers;
    config.receiverCount = request.receiverCount;
    config.message = FirmwareI18n::Text::literal(message()) /* i18n-data: The person's own message, or the localized default. */;
    config.onEditMessage = [this] { editMessage(); };
    config.onSend = [this] { sendRequest(); };
    config.onCancel = [this] { discardRequest(); };
    Display::introductionRequestScreen.configure(std::move(config));
    enter(Step::Compose);
    Display::transitionToScreen(&Display::introductionRequestScreen);
}

void IntroductionFlow::editMessage()
{
    MaintenanceReasonScreen::Config config;
    config.resourceName = resourceName;
    config.title = Message::IntroductionMessage;
    config.placeholder = Message::IntroductionMessage;
    config.confirmLabel = Message::ApplyText;
    config.minCharacters = 1;
    config.initialText = message();
    config.onConfirm = [this](const std::string &text) {
        draft = text;
        draftUser = host.flowUsername();
        draftResourceId = resourceId;
        showCompose();
    };
    config.onCancel = [this] { showCompose(); };
    Display::maintenanceReasonScreen.configure(std::move(config));
    enter(Step::EditMessage);
    Display::transitionToScreen(&Display::maintenanceReasonScreen);
}

void IntroductionFlow::sendRequest()
{
    Display::introductionRequestScreen.showSending();
    waitForServer(Step::SendingRequest, api.requestIntroduction(resourceId, message(), requestAttempt));
}

void IntroductionFlow::onRequestReply(const Reply &reply)
{
    if (reply.success)
    {
        draft.clear();
        beeper.successBeep();
        host.refreshResources(); // brings "requested today at ..."
        StatusScreen::Config config = StatusScreen::success(Message::IntroductionRequestSent, Message::IntroductionRequestSentHint);
        config.button = true;
        config.buttonLabel = Message::Ok;
        config.autoReturnMs = 8000;
        return showResult(std::move(config));
    }
    beeper.errorBeep();
    if (reply.error == "RATE_LIMITED")
    {
        StatusScreen::Config config = StatusScreen::warning(Message::TooManyRequests, Message::TryAgainInAMinute);
        config.autoReturnMs = 0;
        return showResult(std::move(config));
    }
    if (reply.error == "NO_INTRODUCER" || resourceGone(reply))
    {
        host.refreshResources();
        return showResult(StatusScreen::failure(Message::IntroductionRequestNotSent,
                                                reply.error == "NO_INTRODUCER" ? Message::NoIntroducerAskTeam
                                                                               : Message::ResourceNoLongerAvailable));
    }
    showRequestFailure(Message::RequestFailedMessageKept);
}

void IntroductionFlow::showRequestFailure(const Text &reason)
{
    StatusScreen::Config config = StatusScreen::failure(Message::IntroductionRequestNotSent, reason);
    config.secondaryLabel = Message::Cancel;
    config.onSecondary = [this] { discardRequest(); };
    config.buttonLabel = Message::Retry;
    config.onButton = [this] { showCompose(); };
    showResult(std::move(config));
}

// --- Giving an introduction by card -------------------------------------------------------------

void IntroductionFlow::openGrant(uint32_t id)
{
    const API::ResourceBrief *resource = host.flowResource(id);
    if (!resource || !resource->introductionManagement.allowed || !begin(id)) return;
    waitForCard();
}

void IntroductionFlow::waitForCard(const Text &notice)
{
    grantId.clear();
    personName.clear();
    if (!Display::isActive(&Display::introductionTapScreen))
    {
        Display::introductionTapScreen.configure({resourceName, [this] { backToManage(); }});
        Display::transitionToScreen(&Display::introductionTapScreen);
    }
    if (notice.empty()) Display::introductionTapScreen.showWaiting();
    else Display::introductionTapScreen.showRefused(notice);
    enter(Step::Tap);
    host.restartSignOut();
    portENTER_CRITICAL(&cardMux);
    cardPresent = false;
    portEXIT_CRITICAL(&cardMux);
    cardWanted = true;
    // A card still lying on the reader is not read again: the next one has to be tapped deliberately.
    nfc.enableCardDetection();
}

void IntroductionFlow::stopWaitingForCard()
{
    cardWanted = false;
    portENTER_CRITICAL(&cardMux);
    cardPresent = false;
    portEXIT_CRITICAL(&cardMux);
}

void IntroductionFlow::onCardReply(const Reply &reply)
{
    if (reply.success)
    {
        beeper.successBeep();
        grantId = reply.grantId;
        personName = reply.displayName;
        showGrantConfirm();
        return;
    }
    if (reply.error == "NOT_AUTHORIZED") return showNotAllowed();
    if (resourceGone(reply)) return showResourceGone(Message::IntroductionNotSaved);
    beeper.errorBeep();
    waitForCard(FirmwareI18n::cardRefusal(reply.error));
}

void IntroductionFlow::showGrantConfirm()
{
    enter(Step::ConfirmGrant);
    host.restartSignOut();
    nfc.enableCardDetection();
    configureTarget(true);
}

void IntroductionFlow::saveGrant(uint32_t group)
{
    groupId = group;
    if (!Display::isActive(&Display::introductionTargetScreen)) configureTarget(true);
    Display::introductionTargetScreen.showProgress(Message::SavingIntroduction, targetText());
    waitForServer(Step::SavingGrant, api.confirmIntroductionGrant(resourceId, groupId, grantId));
}

void IntroductionFlow::onGrantReply(const Reply &reply)
{
    if (reply.success)
    {
        beeper.successBeep();
        if (reply.alreadyIntroduced)
            return showGrantResult(Message::AlreadyIntroduced,
                                   groupId ? Message::PersonAlreadyIntroducedToGroup : Message::PersonAlreadyIntroducedTo);
        return showGrantResult(Message::IntroductionSaved, groupId ? Message::PersonMayUseGroup : Message::PersonMayUseResource);
    }
    if (reply.error == "NOT_AUTHORIZED") return showNotAllowed();
    if (resourceGone(reply)) return showResourceGone(Message::IntroductionNotSaved);
    beeper.errorBeep();
    // The check of the card no longer counts: the person taps again.
    if (reply.error == "GRANT_EXPIRED" || reply.error.rfind("CARD_", 0) == 0 || reply.error == "UID_ONLY_CARDS_DISABLED")
        return waitForCard(FirmwareI18n::cardRefusal(reply.error));
    showGrantFailure(Message::PleaseTryAgain);
}

void IntroductionFlow::showGrantFailure(const Text &reason)
{
    StatusScreen::Config config = StatusScreen::failure(Message::IntroductionNotSaved, reason);
    config.secondaryLabel = Message::Cancel;
    config.onSecondary = [this] { backToManage(); };
    config.buttonLabel = Message::Retry;
    // The same card check again: the server introduces once however often it is asked.
    config.onButton = [this] { saveGrant(groupId); };
    showResult(std::move(config));
}

// `sentence` says what holds for {0}, the person, and {1}, the target. Long names are shortened, not what it says.
void IntroductionFlow::showGrantResult(Message title, Message sentence)
{
    const lv_font_t *font = &attractap_font_montserrat_latin1_18;
    const std::string target = targetText().render(State::getActiveLanguage());
    const auto shorten = [&](const std::string &name) {
        return fittingText(name, font, ScreenChrome::ContentWidth, 1, [](const Text &shown) { return shown; });
    };
    const Text text = fittingText(target, font, ScreenChrome::ContentWidth, 3, [&](const Text &shownTarget) {
        return Text::format(sentence, {shorten(personName), shownTarget});
    });
    StatusScreen::Config config = StatusScreen::success(title, text);
    config.button = true;
    config.autoReturnMs = 0;
    config.secondaryLabel = Message::Finished;
    config.onSecondary = [this] { leave(); };
    config.buttonLabel = Message::NextPerson;
    config.onButton = [this] { waitForCard(); };
    showResult(std::move(config));
}

// --- Starting a mass introduction ---------------------------------------------------------------

void IntroductionFlow::openMassStart(uint32_t id)
{
    const API::ResourceBrief *resource = host.flowResource(id);
    if (!resource || !resource->introductionManagement.allowed || !begin(id)) return;
    showMassTarget();
}

void IntroductionFlow::showMassTarget()
{
    enter(Step::ChooseMassTarget);
    configureTarget(false);
}

void IntroductionFlow::startMass(uint32_t group)
{
    groupId = group;
    Display::introductionTargetScreen.showProgress(Message::StartingMassIntroduction, targetText());
    waitForServer(Step::StartingMass, api.startMassIntroduction(resourceId, groupId));
}

void IntroductionFlow::onMassReply(const Reply &reply)
{
    if (reply.error == "NOT_AUTHORIZED") return showNotAllowed();
    if (resourceGone(reply)) return showResourceGone(Message::MassIntroductionNotStarted);
    beeper.errorBeep();
    if (reply.error == "READER_BUSY")
    {
        StatusScreen::Config config = StatusScreen::warning(Message::ReaderBusyTitle, Message::PleaseTryAgainShortly);
        config.autoReturnMs = 0;
        config.onButton = [this] { showMassTarget(); };
        return showResult(std::move(config));
    }
    showMassFailure(Message::PleaseTryAgain);
}

void IntroductionFlow::showMassFailure(const Text &reason)
{
    StatusScreen::Config config = StatusScreen::failure(Message::MassIntroductionNotStarted, reason);
    config.secondaryLabel = Message::Cancel;
    config.onSecondary = [this] { backToManage(); };
    config.buttonLabel = Message::Retry;
    config.onButton = [this] { showMassTarget(); };
    showResult(std::move(config));
}
#endif
