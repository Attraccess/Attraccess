// A session start or end that a device of the machine did not carry out (ATT-1760, ATT-1764), and the message to the
// people who manage the machine.
// FEATURE: api-device-failure

#include "../api.hpp"
#include "../../display/ui/ui_text.hpp"
#include <cstring>

namespace
{
    std::string shownText(JsonVariantConst value)
    {
        const char *text = value.as<const char *>();
        if (!text) return std::string();
        // Never longer than the original: characters the fonts do not have become one byte.
        std::string shown(std::strlen(text) + 1, '\0');
        if (ui::sanitizeLatin1(text, shown.data(), shown.size()) < 0) return std::string();
        shown.resize(std::strlen(shown.c_str()));
        return shown;
    }
}

API::DeviceFailure::Kind API::readFailureKind(JsonVariantConst value)
{
    using Kind = API::DeviceFailure::Kind;
    const char *kind = value.as<const char *>();
    if (!kind) return Kind::Failed;
    if (std::strcmp(kind, "no-answer") == 0) return Kind::NoAnswer;
    if (std::strcmp(kind, "refused") == 0) return Kind::Refused;
    if (std::strcmp(kind, "unconfirmed") == 0) return Kind::Unconfirmed;
    return Kind::Failed;
}

void API::readFailureDetails(JsonObjectConst payload, ActionResult &out)
{
    if (out.error == "START_BLOCKED") this->readBlockReason(payload["reason"], out);
    if (out.error != "SESSION_END_DEVICE_FAILED" && out.error != "START_DEVICE_FAILED") return;
    const JsonObjectConst failure = payload["failure"].as<JsonObjectConst>();
    out.failure.kind = API::readFailureKind(failure["kind"]);
    out.failure.deviceName = shownText(failure["deviceName"]);
    out.failure.reasonDe = shownText(failure["reason"]["de"]);
    out.failure.reasonEn = shownText(failure["reason"]["en"]);
    out.failure.usageId = failure["usageId"] | 0u;
    out.failure.canForceEnd = failure["canForceEnd"] | false;
    out.failure.canContactManager = failure["canContactManager"] | false;
}

API::EndedDespite API::readEndedDespite(JsonVariantConst value)
{
    const char *despite = value.as<const char *>();
    if (!despite || !*despite) return EndedDespite::No;
    if (std::strcmp(despite, "maintenance-started") == 0) return EndedDespite::MaintenanceStarted;
    if (std::strcmp(despite, "maintenance-active") == 0) return EndedDespite::MaintenanceActive;
    if (std::strcmp(despite, "maintenance-requested") == 0) return EndedDespite::MaintenanceRequested;
    if (std::strcmp(despite, "maintenance-request-failed") == 0) return EndedDespite::MaintenanceRequestFailed;
    return EndedDespite::Forced;
}

uint32_t API::contactMachineManager(uint32_t resourceId, uint32_t usageId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["usageId"] = usageId;
    return this->sendResourceRequest("CONTACT_MACHINE_MANAGER", resourceId, payload);
}

bool API::handleContactManagerAnswer(const char *type)
{
    if (std::strcmp(type, "CONTACT_MACHINE_MANAGER") != 0) return false;
    this->sendAck(type, this->inboundMessageId());
    const JsonObjectConst payload = inboundDoc["data"]["payload"].as<JsonObjectConst>();
    const char *code = payload["error"].as<const char *>();
    std::string error = code ? code : "";
    // Only a clear yes counts as sent.
    if (error.empty() && !(payload["success"] | false)) error = "CONTACT_FAILED";
    if (!error.empty()) this->logger.errorf("%s refused: %s", type, error.c_str());
    if (this->contactManagerAnswerCallback) this->contactManagerAnswerCallback(payload["requestId"] | 0u, error);
    return true;
}
