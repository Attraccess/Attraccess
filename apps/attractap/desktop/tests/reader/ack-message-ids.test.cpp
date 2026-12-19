#include "workflow.hpp"

// Every ACK echoes the messageId of the message it acknowledges, so the server matches it to exactly that send. Readers
// before 2.29.4 echoed it for UI_* messages only.
void ReaderWorkflow::testAckMessageIds()
{
    boot();
    const auto expectEcho = [&](const char *type, uint32_t messageId) {
        const auto ack = server.last((std::string("ACK_") + type).c_str());
        const uint32_t echoed = ack["data"]["messageId"] | 0u;
        if (echoed != messageId)
            throw std::runtime_error(std::string("ACK_") + type + " carries messageId " + std::to_string(echoed) +
                                     " instead of " + std::to_string(messageId));
    };
    const auto pushed = [&](const char *type, const std::string &payload, uint32_t messageId) {
        server.push(type, payload, messageId);
        pump();
        expectEcho(type, messageId);
    };

    pushed("READER_AUTHENTICATED", R"({"name":"Test reader","language":"en"})", 11);
    pushed("RESOURCE_LIST", R"({"resources":[]})", 12);
    // A maintenance answer, a billing answer and a flow reply have handlers of their own.
    pushed("MAINTENANCE_DETAILS", R"({"requestId":0})", 13);
    pushed("BILLING_GET_BALANCE", R"({"requestId":0})", 14);
    pushed("GET_DOCUMENTATION", R"({"requestId":0})", 15);
    // An error answer is acknowledged as well.
    pushed("PROJECTS_OF_USER", R"({"error":"FORBIDDEN"})", 16);
    std::cout << "PASS every ACK echoes the messageId" << std::endl;
}
