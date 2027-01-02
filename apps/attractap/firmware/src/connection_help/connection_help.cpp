#include "connection_help.hpp"

#include <mutex>
#include <string>

#include "../platform.hpp"
#include "../settings/settings.hpp"
#include "../state/state.hpp"
#include "problem_policy.hpp"

using connection_help::Cause;
using connection_help::ProblemPolicy;

static std::mutex mutex;
static ProblemPolicy policy;
static ConnectionHelp::Details lastDetails;
static bool isReady = false;
// The address and Wi-Fi the current judgement is about.
static std::string judgedSettings;

static Cause sessionCause()
{
    switch (State::getSessionProblem())
    {
    case State::SESSION_PROBLEM_SERVER_UNTRUSTED: return Cause::ServerUntrusted;
    case State::SESSION_PROBLEM_HANDSHAKE_FAILED: return Cause::SessionFailed;
    case State::SESSION_PROBLEM_NONE: break;
    }
    return Cause::None;
}

void ConnectionHelp::reportFailure(Cause cause, bool searchingCertificate, const Details &details)
{
    std::lock_guard<std::mutex> lock(mutex);
    lastDetails = details;
    policy.onFailure(cause, searchingCertificate);
}

void ConnectionHelp::serverAnswered()
{
    std::lock_guard<std::mutex> lock(mutex);
    lastDetails = {};
    policy.onServerAnswered();
}

void ConnectionHelp::resumeOutage()
{
    std::lock_guard<std::mutex> lock(mutex);
    policy.resumeOutage();
}

void ConnectionHelp::retry()
{
    std::lock_guard<std::mutex> lock(mutex);
    policy.retry(millis());
}

ConnectionHelp::Snapshot ConnectionHelp::snapshot()
{
    std::lock_guard<std::mutex> lock(mutex);
    return {policy.shown(), policy.last(), policy.retrying(), isReady, lastDetails};
}

bool ConnectionHelp::loop()
{
#ifndef DEMO_MODE
    const State::NetworkState network = State::getNetworkState();
    const State::EnrollmentState enrollment = State::getEnrollmentState();
    ProblemPolicy::Status status;
    status.networkUp = network.wifi_connected || network.ethernet_connected;
    status.ready = status.networkUp && State::getWebsocketState().connected &&
                   (State::getApiState().authenticated || (enrollment.pending && !enrollment.stale));
    status.session = sessionCause();
    status.sessionReports = State::getSessionProblemReports();
    const AttraccessApiConfig server = Settings::getAttraccessApiConfig();
    const std::string settings = server.hostname + '\n' + std::to_string(server.port) + (server.useSSL ? "s\n" : "\n") +
                                 Settings::getNetworkConfig().ssid;

    std::lock_guard<std::mutex> lock(mutex);
    isReady = status.ready;
    // Another address or Wi-Fi: what was wrong with the old one says nothing about it. The first look after a start
    // changes nothing, resumeOutage() may have come before it.
    if (settings != judgedSettings)
    {
        if (!judgedSettings.empty())
        {
            policy.settingsChanged(millis());
            lastDetails = {};
        }
        judgedSettings = settings;
    }
    // Without a server address there is nothing to explain yet: the setup screens lead on.
    if (server.hostname.empty()) policy = ProblemPolicy();
    else policy.tick(status, millis());
    return policy.takeAttemptRequest();
#else
    return false;
#endif
}
