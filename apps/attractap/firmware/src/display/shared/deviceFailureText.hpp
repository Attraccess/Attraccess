#pragma once

#include "../../api/device_failure_types.hpp"
#include "../messages.hpp"

// What the reader says about a device that did not carry out a session start or end (ATT-1760, ATT-1764).
namespace DeviceFailureText
{
    using DeviceFailure = ApiDeviceFailure::DeviceFailure;
    using EndedDespite = ApiDeviceFailure::EndedDespite;

    inline FirmwareI18n::Text notEnded(DeviceFailure::Kind kind)
    {
        using FirmwareI18n::Message;
        switch (kind)
        {
        case DeviceFailure::Kind::NoAnswer: return Message::EndNoAnswer;
        case DeviceFailure::Kind::Refused: return Message::EndRefused;
        case DeviceFailure::Kind::Unconfirmed: return Message::EndUnconfirmed;
        default: return Message::EndStepFailed;
        }
    }

    inline FirmwareI18n::Text notStarted(DeviceFailure::Kind kind)
    {
        using FirmwareI18n::Message;
        switch (kind)
        {
        case DeviceFailure::Kind::NoAnswer: return Message::StartNoAnswer;
        case DeviceFailure::Kind::Refused: return Message::StartRefused;
        case DeviceFailure::Kind::Unconfirmed: return Message::StartUnconfirmed;
        default: return Message::StartStepFailed;
        }
    }

    // Empty without a name.
    inline FirmwareI18n::Text device(const DeviceFailure &failure)
    {
        if (failure.deviceName.empty()) return FirmwareI18n::Text();
        return FirmwareI18n::Text::format(FirmwareI18n::Message::FailedDevice,
                                          {FirmwareI18n::Text::literal(failure.deviceName) /* i18n-data: User-supplied device name; preserve exact contents. */});
    }

    // Empty without a reason in `language`.
    inline FirmwareI18n::Text reason(const DeviceFailure &failure, const std::string &language)
    {
        const std::string &text = failure.reason(language);
        if (text.empty()) return FirmwareI18n::Text();
        return FirmwareI18n::Text::format(FirmwareI18n::Message::FailureReason,
                                          {FirmwareI18n::Text::literal(text) /* i18n-data: Server-localized reason, already chosen for the current language. */});
    }

    // Both of them, or the one there is.
    inline FirmwareI18n::Text details(const DeviceFailure &failure, const std::string &language)
    {
        const FirmwareI18n::Text name = device(failure), why = reason(failure, language);
        if (name.empty()) return why;
        if (why.empty()) return name;
        return FirmwareI18n::Text::format(FirmwareI18n::Message::StatusPair, {name, why});
    }

    // The machine may still be on, and what was done about it. Empty for a session that ended normally.
    inline FirmwareI18n::Text endedDespite(EndedDespite despite)
    {
        using FirmwareI18n::Message;
        const auto also = [](Message what) {
            return FirmwareI18n::Text::format(Message::Sentences, {Message::MachineMayStillBeOn, what});
        };
        switch (despite)
        {
        case EndedDespite::No: return FirmwareI18n::Text();
        case EndedDespite::MaintenanceStarted: return also(Message::DespiteMaintenanceStarted);
        case EndedDespite::MaintenanceActive: return also(Message::DespiteMaintenanceActive);
        case EndedDespite::MaintenanceRequested: return also(Message::DespiteMaintenanceRequested);
        case EndedDespite::MaintenanceRequestFailed: return also(Message::DespiteRequestFailed);
        default: return Message::MachineMayStillBeOn;
        }
    }
}
