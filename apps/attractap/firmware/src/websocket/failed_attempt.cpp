// What the reader makes of a WebSocket attempt that did not work out (ATT-2064): the cause, the next certificate
// authority, and how long to wait. The WebSocket task only notes what happened; the connect task judges it here,
// because that may take another short request to the server.

#include "websocket.hpp"
#include "server_check.hpp"
#include "../platform.hpp"

using connection_help::Attempt;
using connection_help::Cause;
using connection_help::Check;
using connection_help::Verdict;

// The client hands out the details once and clears them: a new client with DISCONNECTED, a reused one already with the
// ERROR before it. In events of any other type those fields are not even initialised.
void Websocket::noteAttemptError(const esp_websocket_event_data_t *data)
{
    if (!data) return;
    const auto &error = data->error_handle;
    if (error.error_type == WEBSOCKET_ERROR_TYPE_TCP_TRANSPORT && (error.esp_tls_last_esp_err != 0 || this->attemptError.esp_tls_last_esp_err == 0))
        this->attemptError = error;
}

void Websocket::noteFailedAttempt(const esp_websocket_event_data_t *data)
{
    noteAttemptError(data);
    const auto error = this->attemptError;
    Attempt attempt;
    attempt.useSSL = this->_lastApiConfig.useSSL;
    attempt.opened = this->attemptOpened;
    attempt.transportError = error.esp_tls_last_esp_err;
    attempt.tlsError = error.esp_tls_stack_err < 0 ? -error.esp_tls_stack_err : error.esp_tls_stack_err;
    attempt.certificateFlags = static_cast<uint32_t>(error.esp_tls_cert_verify_flags);
    attempt.socketError = error.esp_transport_sock_errno;
    // Left over from an earlier attempt when this one did not get as far as HTTP.
    attempt.httpStatus = attempt.transportError == 0 && !attempt.opened && data ? data->error_handle.esp_ws_handshake_status_code : 0;
    std::lock_guard<std::mutex> lock(this->failedAttemptMutex);
    this->failedAttempt = attempt;
}

// A connection that was fine and broke: nothing to explain, just the back-off.
void Websocket::noteLostConnection()
{
    growReconnectBackoff();
    this->nextRetryDelayMs = this->reconnectBackoffMs;
}

// The first real WebSocket frame proves the connection. What follows a redirect or an error page looks like frames
// with reserved opcodes.
void Websocket::noteInboundFrame(uint8_t opcode)
{
    const bool real = opcode == WS_TRANSPORT_OPCODES_TEXT || opcode == WS_TRANSPORT_OPCODES_BINARY ||
                      opcode == WS_TRANSPORT_OPCODES_PING || opcode == WS_TRANSPORT_OPCODES_PONG;
    if (!real || this->attemptAnswered.exchange(true)) return;
    resetReconnectBackoff();
    ConnectionHelp::serverAnswered();
}

void Websocket::judgeFailedAttempt()
{
    std::optional<Attempt> failed;
    {
        std::lock_guard<std::mutex> lock(this->failedAttemptMutex);
        failed.swap(this->failedAttempt);
    }
    if (!failed) return;
    // This failure is the answer somebody waits for.
    this->attemptRequested = false;
    const Attempt &attempt = *failed;

    Check check;
    connection_help::firstLook(attempt, check);
    // esp_websocket_client keeps the HTTP status of one attempt for the next: start over after any answer. Its memory
    // also has to be free before the check opens another connection.
    if (check != Check::None || attempt.httpStatus != 0) destroyClient();

    const char *caPem = nullptr;
    if (check == Check::ServerInfo && attempt.useSSL) this->_certManager.getCertificate(&caPem);
    const auto answer = ServerCheck::run(check, this->_lastApiConfig, caPem);
    // The check takes seconds. If the address changed meanwhile, its answer is about the old server.
    if (Settings::getAttraccessApiConfig() != this->_lastApiConfig) return;
    const Verdict verdict = connection_help::conclude(attempt, check, answer);

    // Not final yet: another certificate is tried, or a known one gets its second chance.
    bool searching = false;
    bool anotherCertificate = false;
    if (verdict.certificateError && !verdict.wrongName)
    {
        anotherCertificate = this->_certManager.isSearching();
        searching = !this->_certManager.markFailure();
    }
    this->certificateSearching = searching && anotherCertificate;
    if (searching)
    {
        // At once, apart from a breath for the server.
        this->nextRetryDelayMs = (millis() - this->lastReconnectAttemptTime) + this->CERT_SEARCH_PAUSE_MS;
    }
    else
    {
        growReconnectBackoff();
        this->nextRetryDelayMs = this->reconnectBackoffMs;
    }
    this->networkWorks = verdict.networkWorks;
    this->networkWorksSeenMs = millis();

    const int httpStatus = answer.httpStatus != 0 ? answer.httpStatus : attempt.httpStatus;
    logger.warnf("Connection attempt failed: %s (http=%d tls=0x%x/0x%x flags=0x%x errno=%d%s)", connection_help::code(verdict.cause),
                 httpStatus, (unsigned)attempt.transportError, (unsigned)attempt.tlsError, (unsigned)attempt.certificateFlags,
                 attempt.socketError, searching ? ", not final" : "");
    ConnectionHelp::reportFailure(verdict.cause, searching,
                                  {httpStatus, attempt.transportError, attempt.tlsError, attempt.certificateFlags, attempt.socketError});
}

void Websocket::retryNow()
{
    // The connect task owns the certificate manager and the back-off: it picks this up before its next look.
    this->retryRequested = true;
}

void Websocket::applyRetryRequest()
{
    if (this->attemptRequested.exchange(false)) this->lastReconnectAttemptTime = millis() - this->nextRetryDelayMs;
    if (!this->retryRequested.exchange(false)) return;
    if (ConnectionHelp::snapshot().last == Cause::Certificate || ConnectionHelp::shown() == Cause::Certificate)
        this->_certManager.startFreshSearch();
    resetReconnectBackoff();
    this->lastReconnectAttemptTime = millis() - this->nextRetryDelayMs;
}

// The last failure and the pause that grew for the old address say nothing about a new one.
void Websocket::applyAddressChange()
{
    const AttraccessApiConfig config = Settings::getAttraccessApiConfig();
    const std::string address = config.hostname + ":" + std::to_string(config.port) + (config.useSSL ? "s" : "");
    if (address == this->backoffAddress) return;
    const bool changed = !this->backoffAddress.empty();
    this->backoffAddress = address;
    if (!changed) return;
    {
        std::lock_guard<std::mutex> lock(this->failedAttemptMutex);
        this->failedAttempt.reset();
    }
    this->certificateSearching = false;
    resetReconnectBackoff();
    this->lastReconnectAttemptTime = millis() - this->nextRetryDelayMs;
}
