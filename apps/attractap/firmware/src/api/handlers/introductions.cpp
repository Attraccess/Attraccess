// Introductions at the reader (ATT-1568): asking for one, granting one by card, starting a mass introduction.
// FEATURE: api-introductions

#include "../api.hpp"
#include "display-name.hpp"
#include <cstring>

uint32_t API::sendFlowRequest(const char *type, JsonObject payload)
{
    const uint32_t requestId = ++this->nextRequestId;
    payload["requestId"] = requestId;
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession;
    return this->sendMessage(type, payload) ? requestId : 0;
}

uint32_t API::requestIntroduction(uint32_t resourceId, const std::string &message, uint32_t &attempt)
{
    if (!attempt) attempt = ++this->nextRequestId;
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    payload["message"] = message;
    payload["attempt"] = attempt;
    return this->sendFlowRequest("REQUEST_INTRODUCTION", payload);
}

uint32_t API::sendIntroductionGrantCard(uint32_t resourceId, const uint8_t *uid, uint8_t uidLength)
{
    CardSessionIdBuf cardSession;
    const bool signedIn = copyCardSessionId(cardSession);
    uint32_t detectionId = 0;
    return this->sendCardDetected("introduction-grant", uid, uidLength, resourceId, nullptr,
                                  signedIn ? cardSession : nullptr, &detectionId)
               ? detectionId
               : 0;
}

uint32_t API::confirmIntroductionGrant(uint32_t resourceId, uint32_t groupId, const std::string &grantId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    if (groupId != 0) payload["groupId"] = groupId;
    payload["grantId"] = grantId;
    return this->sendFlowRequest("CONFIRM_INTRODUCTION_GRANT", payload);
}

uint32_t API::startMassIntroduction(uint32_t resourceId, uint32_t groupId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    if (groupId != 0) payload["groupId"] = groupId;
    return this->sendFlowRequest("START_MASS_INTRODUCTION", payload);
}

void API::finishMassIntroduction(const char *sessionId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["sessionId"] = sessionId;
    this->sendMessage("MASS_INTRODUCTION_FINISH", payload);
}

bool API::isFlowReply(const char *eventType)
{
    static constexpr const char *const TYPES[] = {
        "REQUEST_INTRODUCTION",    "INTRODUCTION_GRANT_CARD", "CONFIRM_INTRODUCTION_GRANT",
        "START_MASS_INTRODUCTION", "GET_DOCUMENTATION",       "GET_DOCUMENTATION_IMAGE",
        "GET_RESOURCE_IMAGE",
    };
    for (const char *type : TYPES)
        if (strcmp(eventType, type) == 0) return true;
    return false;
}

void API::onFlowReply(const char *eventType, JsonObjectConst payload)
{
    if (strcmp(eventType, "GET_DOCUMENTATION") == 0) return this->onDocumentation(payload);
    if (strcmp(eventType, "GET_DOCUMENTATION_IMAGE") == 0) return this->onDocumentationImage(payload);
    if (strcmp(eventType, "GET_RESOURCE_IMAGE") == 0) return this->onResourceImage(payload);
    if (!this->introductionReplyCallback) return;

    using Kind = IntroductionReply::Kind;
    IntroductionReply reply;
    reply.kind = strcmp(eventType, "REQUEST_INTRODUCTION") == 0         ? Kind::Request
                 : strcmp(eventType, "INTRODUCTION_GRANT_CARD") == 0    ? Kind::GrantCard
                 : strcmp(eventType, "CONFIRM_INTRODUCTION_GRANT") == 0 ? Kind::GrantConfirm
                                                                        : Kind::MassStart;
    reply.requestId = payload["requestId"] | 0u;
    reply.detectionId = payload["detectionId"] | 0u;
    reply.error = payload["error"] | "";
    reply.grantId = payload["grantId"] | "";
    reply.displayName = displayNameOr(payload["displayName"], "");
    reply.alreadyIntroduced = payload["alreadyIntroduced"] | false;
    const bool confirmed = reply.kind == Kind::GrantCard ? !reply.grantId.empty() : (payload["success"] | false);
    reply.success = reply.error.empty() && confirmed;
    if (!reply.success && reply.error.empty()) reply.error = "REQUEST_FAILED";
    if (!reply.success) this->logger.infof("%s refused: %s", eventType, reply.error.c_str());
    this->introductionReplyCallback(reply);
}
