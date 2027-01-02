#pragma once

#include <cstdio>
#include <string>
#include <vector>
#include "../state/language.hpp"
#include "messages.catalog.connection-help.hpp"

// Firmware-owned text is identified independently of its displayed wording.
namespace FirmwareI18n {

inline const char *messageText(Message id, const std::string &locale) {
    const auto index = static_cast<size_t>(id);
    if (index >= static_cast<size_t>(Message::Count)) {
        std::fprintf(stderr, "Unknown firmware message identifier: %zu\n", index);
        return "Something went wrong. Please try again.";
    }
    constexpr size_t mainEntries = sizeof(catalog) / sizeof(catalog[0]);
    constexpr size_t cardRelayEnd = mainEntries + sizeof(cardRelayCatalog) / sizeof(cardRelayCatalog[0]);
    constexpr size_t networkStatusEnd = cardRelayEnd + sizeof(networkStatusCatalog) / sizeof(networkStatusCatalog[0]);
    constexpr size_t sessionUsersEnd = networkStatusEnd + sizeof(sessionUsersCatalog) / sizeof(sessionUsersCatalog[0]);
    constexpr size_t btSetupEnd = sessionUsersEnd + sizeof(btSetupCatalog) / sizeof(btSetupCatalog[0]);
    constexpr size_t sessionDurationEnd = btSetupEnd + sizeof(sessionDurationCatalog) / sizeof(sessionDurationCatalog[0]);
    constexpr size_t formImagesEnd = sessionDurationEnd + sizeof(formImagesCatalog) / sizeof(formImagesCatalog[0]);
    constexpr size_t secureConversionEnd = formImagesEnd + sizeof(secureConversionCatalog) / sizeof(secureConversionCatalog[0]);
    constexpr size_t maintenanceEnd = secureConversionEnd + sizeof(maintenanceCatalog) / sizeof(maintenanceCatalog[0]);
    constexpr size_t projectSwitchEnd = maintenanceEnd + sizeof(projectSwitchCatalog) / sizeof(projectSwitchCatalog[0]);
    constexpr size_t manageEnd = projectSwitchEnd + sizeof(manageCatalog) / sizeof(manageCatalog[0]);
    constexpr size_t introductionsEnd = manageEnd + sizeof(introductionsCatalog) / sizeof(introductionsCatalog[0]);
    constexpr size_t billingEnd = introductionsEnd + sizeof(billingCatalog) / sizeof(billingCatalog[0]);
    constexpr size_t pluginScreensEnd = billingEnd + sizeof(pluginScreensCatalog) / sizeof(pluginScreensCatalog[0]);
    constexpr size_t sessionsEnd = pluginScreensEnd + sizeof(sessionsCatalog) / sizeof(sessionsCatalog[0]);
    constexpr size_t resourcePageEnd = sessionsEnd + sizeof(resourcePageCatalog) / sizeof(resourcePageCatalog[0]);
    constexpr size_t sessionFailureEnd = resourcePageEnd + sizeof(sessionFailureCatalog) / sizeof(sessionFailureCatalog[0]);
    const auto &entry = index < mainEntries        ? catalog[index]
                        : index < cardRelayEnd     ? cardRelayCatalog[index - mainEntries]
                        : index < networkStatusEnd ? networkStatusCatalog[index - cardRelayEnd]
                        : index < sessionUsersEnd  ? sessionUsersCatalog[index - networkStatusEnd]
                        : index < btSetupEnd       ? btSetupCatalog[index - sessionUsersEnd]
                        : index < sessionDurationEnd ? sessionDurationCatalog[index - btSetupEnd]
                        : index < formImagesEnd    ? formImagesCatalog[index - sessionDurationEnd]
                                                   : index < secureConversionEnd ? secureConversionCatalog[index - formImagesEnd]
                                                    : index < maintenanceEnd ? maintenanceCatalog[index - secureConversionEnd]
                                                    : index < projectSwitchEnd ? projectSwitchCatalog[index - maintenanceEnd]
                                                    : index < manageEnd ? manageCatalog[index - projectSwitchEnd]
                                                    : index < introductionsEnd ? introductionsCatalog[index - manageEnd]
                                                    : index < billingEnd ? billingCatalog[index - introductionsEnd]
                                                    : index < pluginScreensEnd ? pluginScreensCatalog[index - billingEnd]
                                                    : index < sessionsEnd ? sessionsCatalog[index - pluginScreensEnd]
                                                    : index < resourcePageEnd ? resourcePageCatalog[index - sessionsEnd]
                                                    : index < sessionFailureEnd ? sessionFailureCatalog[index - resourcePageEnd]
                                                    : connectionHelpCatalog[index - sessionFailureEnd];
    return Language::text(entry.en, entry.de, locale);
}

// A text value retains its identity and arguments until the widget is deleted.
// Literal data is never looked up, parsed as a format string, or translated.
struct Text {
    Message id = Message::Count;
    std::string value;
    std::vector<Text> arguments;
    bool isLiteral = true;

    Text() = default;
    Text(Message message) : id(message), isLiteral(false) {}
    static Text literal(std::string data) { Text result; result.value = std::move(data); return result; }
    static Text format(Message message, std::vector<Text> args) {
        Text result(message); result.arguments = std::move(args); return result;
    }
    bool empty() const { return isLiteral && value.empty(); }
    void clear() { *this = Text(); }
    bool operator==(const Text &other) const {
        return id == other.id && value == other.value && arguments == other.arguments && isLiteral == other.isLiteral;
    }
    bool operator!=(const Text &other) const { return !(*this == other); }
    std::string render(const std::string &locale) const {
        if (isLiteral) return value;
        const std::string pattern = messageText(id, locale);
        std::string result;
        for (size_t i = 0; i < pattern.size();) {
            if (pattern[i] == '{' && i + 2 < pattern.size() && pattern[i + 1] >= '0' && pattern[i + 1] <= '9' && pattern[i + 2] == '}') {
                const size_t argument = pattern[i + 1] - '0';
                if (argument < arguments.size()) result += arguments[argument].render(locale);
                else std::fprintf(stderr, "Missing argument %zu for firmware message %zu\n", argument, static_cast<size_t>(id));
                i += 3;
            } else result += pattern[i++];
        }
        return result;
    }
};
// `min` and `max` are the limits of a number field, empty when not set. Without them (not a number at all, or a
// server that does not send them) the number is only called invalid.
inline Text formError(const std::string &code, const std::string &min = "", const std::string &max = "") {
    if (code == "INVALID_NUMBER" && !(min.empty() && max.empty())) {
        const Text lowest = Text::literal(min) /* i18n-data: Limit of a number field, as it can be typed. */;
        const Text highest = Text::literal(max) /* i18n-data: Limit of a number field, as it can be typed. */;
        if (max.empty()) return Text::format(Message::NumberTooSmall, {lowest});
        if (min.empty()) return Text::format(Message::NumberTooLarge, {highest});
        return Text::format(Message::NumberOutOfRange, {lowest, highest});
    }
    if (code == "REQUIRED_FIELD") return Message::RequiredField;
    if (code == "INVALID_NUMBER") return Message::InvalidNumber;
    if (code == "INVALID_SELECTION") return Message::InvalidSelection;
    if (code == "INVALID_INPUT" || code == "UNKNOWN_FIELD") return Message::InvalidInput;
    // Unknown or legacy messages have no reliable language. Keep diagnostics
    // in the API log and display the English fallback.
    return Text::literal(messageText(Message::InvalidInput, "en"));
}
// The localized text for a reader error code, or an empty Text for codes the reader does not know.
inline Text knownReaderError(const std::string &code) {
    if (code == "USER_NOT_SET") return Message::NoUserSelected;
    if (code == "INVALID_PARAMS") return Message::ErrorInvalidParams;
    if (code == "CARD_ALREADY_ENROLLED") return Message::ErrorCardAlreadyEnrolled;
    if (code == "ENROLL_NEW_CARD_DATA_NOT_SET") return Message::ErrorEnrollNewCardDataNotSet;
    if (code == "KEY_NOT_SET") return Message::ErrorKeyNotSet;
    if (code == "USER_NOT_FOUND") return Message::ErrorUserNotFound;
    if (code == "RESET_NFC_CARD_DATA_NOT_SET") return Message::ErrorResetNfcCardDataNotSet;
    if (code == "INVALID_UID") return Message::ErrorInvalidUid;
    if (code == "CARD_NOT_FOUND") return Message::ErrorCardNotFound;
    if (code == "CARD_NOT_ACTIVE") return Message::ErrorCardNotActive;
    if (code == "INVALID_RESOURCE_ID") return Message::ErrorInvalidResourceId;
    if (code == "READER_NOT_FOUND") return Message::ErrorReaderNotFound;
    if (code == "RESOURCE_NOT_ASSOCIATED_WITH_READER") return Message::ErrorResourceNotAssociatedWithReader;
    if (code == "USER_NOT_AUTHENTICATED") return Message::ErrorUserNotAuthenticated;
    if (code == "ResourceInUseError") return Message::ErrorResourceInUse;
    if (code == "ResourceFullError") return Message::ErrorResourceFull;
    if (code == "AlreadyHasActiveSessionError") return Message::ErrorAlreadyHasActiveSession;
    if (code == "NoOwnActiveSessionError") return Message::ErrorNoOwnActiveSession;
    // A project switch, start or stop holds the session or the machine (stop refusals, ATT-1459).
    if (code == "SESSION_CHANGE_IN_PROGRESS" || code == "MachineBusyError") return Message::ErrorSessionChangeInProgress;
    if (code == "SessionChangeInterruptedError") return Message::ErrorSessionChangeInterrupted;
    if (code == "SESSION_NOT_ACTIVE") return Message::ErrorSessionNotActive;
    if (code == "NOT_ALLOWED_TO_END_SESSION") return Message::ErrorNotAllowedToEndSession;
    if (code == "NOT_ALLOWED_TO_FORCE_END") return Message::ErrorNotAllowedToForceEnd;
    if (code == "PROJECT_SWITCH_SESSION_CHANGED") return Message::ErrorSwitchSessionChanged;
    if (code == "INSUFFICIENT_BALANCE") return Message::InsufficientBalance;
    if (code == "SUMUP_NOT_ENABLED") return Message::ErrorSumupNotEnabled;
    if (code == "INVALID_AMOUNT") return Message::ErrorInvalidAmount;
    if (code == "NO_SUMUP_TERMINALS_AVAILABLE") return Message::ErrorNoSumupTerminalsAvailable;
    if (code == "SUMUP_TOPUP_FAILED") return Message::ErrorSumupTopupFailed;
    if (code == "TOPUP_IN_PROGRESS") return Message::ErrorTopUpInProgress;
    if (code == "BILLING_NOT_LICENSED") return Message::ErrorSumupNotEnabled;
    if (code == "BILLING_UNAVAILABLE") return Message::NotAvailable;
    if (code == "CARD_MISMATCH") return Message::ErrorCardMismatch;
    if (code == "NO_MASS_INTRODUCTION_IN_PROGRESS") return Message::ErrorNoMassIntroductionInProgress;
    if (code == "MASS_INTRODUCTION_FAILED") return Message::ErrorMassIntroductionFailed;
    if (code == "CARD_AUTHENTICATION_FAILED") return Message::ErrorCardAuthenticationFailed;
    if (code == "CARD_NOT_SUPPORTED") return Message::ErrorCardNotSupported;
    if (code == "UID_ONLY_CARDS_DISABLED") return Message::ErrorUidOnlyCardsDisabled;
    if (code == "RANDOM_UID_NOT_SUPPORTED") return Message::ErrorRandomUidNotSupported;
    if (code == "BUSY") return Message::ErrorServerBusy;
    if (code == "CARD_REMOVED") return Message::ErrorCardRemoved;
    if (code == "CARD_TIMEOUT") return Message::ErrorCardTimeout;
    if (code == "ENROLL_NOT_CONFIRMED") return Message::ErrorEnrollNotConfirmed;
    if (code == "NO_FREE_KEY_SLOT") return Message::ErrorNoFreeKeySlot;
    if (code == "CARD_NOT_FACTORY") return Message::ErrorCardNotFactory;
    if (code == "RESET_NOT_CONFIRMED") return Message::ErrorResetNotConfirmed;
    if (code == "WRONG_CARD") return Message::ErrorWrongCard;
    if (code == "CARD_KEY_UNAVAILABLE") return Message::ErrorCardKeyUnavailable;
    if (code == "CARD_MASTER_KEY_UNKNOWN") return Message::ErrorCardKeyUnavailable;
    if (code == "FIRMWARE_UPDATE_REQUIRED") return Message::ErrorFirmwareUpdateRequired;
    if (code == "READER_NOT_ALLOWED_TO_WRITE_CARDS") return Message::ErrorReaderNotAllowedToWriteCards;
    if (code == "SESSION_EXTENSION_EXCEEDS_MAXIMUM") return Message::ErrorExtensionExceedsMaximum;
    if (code == "SESSION_EXTENSION_NOT_POSSIBLE" || code == "SESSION_EXTENSION_INVALID") return Message::ErrorExtensionNotPossible;
    if (code == "SESSION_DURATION_ESTIMATE_EXCEEDS_MAXIMUM") return Message::ErrorEstimateExceedsMaximum;
    if (code == "SESSION_DURATION_ESTIMATE_REQUIRED") return Message::ErrorEstimateRequired;
    if (code == "METER_SWITCH_FAILED") return Message::ErrorMeterSwitchFailed;
    if (code == "ENROLLMENT_EXPIRED" || code == "RESET_EXPIRED") return Message::ErrorCardOperationExpired;
    return Text();
}
// Why a card cannot be used to introduce somebody, in words that help the introducer.
inline Text cardRefusal(const std::string &code) {
    if (code == "CARD_NOT_FOUND" || code == "CARD_AUTHENTICATION_FAILED") return Message::CardUnknownTapAnother;
    if (code == "CARD_NOT_ACTIVE") return Message::CardBlocked;
    if (code == "OWN_CARD") return Message::OwnCardTapped;
    if (code == "UID_ONLY_CARDS_DISABLED") return Message::CardNotSecureEnoughUseBrowser;
    if (code == "GRANT_EXPIRED") return Message::CardCheckExpired;
    const Text known = knownReaderError(code);
    return known.empty() ? Text(Message::PleaseTryAgain) : known;
}
inline Text readerError(const std::string &code) {
    const Text known = knownReaderError(code);
    if (!known.empty()) return known;
    std::fprintf(stderr, "Unknown reader error: %s\n", code.c_str());
    // Unknown server errors have no reliable language; preserve English fallback.
    return Text::literal("Something went wrong. Please try again.");
}
}
