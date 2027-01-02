#include "host_connection_check.hpp"

#include "connection_help/attempt.hpp"
#include "connection_help/connection_help.hpp"

namespace
{
using connection_help::Answer;
using connection_help::Attempt;
using connection_help::Check;

size_t append(char *data, size_t size, size_t count, void *out)
{
    static_cast<std::string *>(out)->append(data, size * count);
    return size * count;
}

int cancelWhenStopping(void *stop, curl_off_t, curl_off_t, curl_off_t, curl_off_t)
{
    return static_cast<const std::atomic_bool *>(stop)->load() ? 1 : 0;
}

Attempt describe(CURL *connection, CURLcode result, bool useSSL)
{
    Attempt attempt;
    attempt.useSSL = useSSL;
    long status = 0;
    curl_easy_getinfo(connection, CURLINFO_RESPONSE_CODE, &status);
    if (status != 0)
    {
        attempt.httpStatus = static_cast<int>(status);
        return attempt;
    }
    switch (result)
    {
    case CURLE_COULDNT_RESOLVE_HOST: attempt.transportError = connection_help::TLS_CANNOT_RESOLVE_HOSTNAME; break;
    case CURLE_PEER_FAILED_VERIFICATION:
        attempt.transportError = connection_help::TLS_HANDSHAKE_FAILED;
        attempt.tlsError = connection_help::MBEDTLS_CERT_VERIFY_FAILED;
        break;
    case CURLE_SSL_CONNECT_ERROR: attempt.transportError = connection_help::TLS_HANDSHAKE_FAILED; break;
    case CURLE_COULDNT_CONNECT:
    case CURLE_OPERATION_TIMEDOUT: attempt.transportError = 0x8004; break; // ESP_ERR_ESP_TLS_FAILED_CONNECT_TO_HOST
    default: break; // the server answered something that is not a WebSocket
    }
    return attempt;
}

CURLcode get(const std::string &url, bool verify, const std::atomic_bool &stopRequested, std::string *response)
{
    CURL *request = curl_easy_init();
    if (!request) return CURLE_FAILED_INIT;
    curl_easy_setopt(request, CURLOPT_URL, url.c_str());
    curl_easy_setopt(request, CURLOPT_TIMEOUT_MS, 6000L);
    curl_easy_setopt(request, CURLOPT_HEADER, 1L);
    curl_easy_setopt(request, CURLOPT_WRITEFUNCTION, append);
    curl_easy_setopt(request, CURLOPT_WRITEDATA, response);
    curl_easy_setopt(request, CURLOPT_NOPROGRESS, 0L);
    curl_easy_setopt(request, CURLOPT_XFERINFOFUNCTION, cancelWhenStopping);
    curl_easy_setopt(request, CURLOPT_XFERINFODATA, &stopRequested);
    // Without verification only to learn whether the port speaks TLS at all; nothing of the answer is used then.
    curl_easy_setopt(request, CURLOPT_SSL_VERIFYPEER, verify ? 1L : 0L);
    curl_easy_setopt(request, CURLOPT_SSL_VERIFYHOST, verify ? 2L : 0L);
    const CURLcode result = curl_easy_perform(request);
    curl_easy_cleanup(request);
    return result;
}

Answer ask(Check check, bool useSSL, const std::string &authority, const std::atomic_bool &stopRequested)
{
    if (check == Check::None) return {};
    const bool secure = useSSL && check == Check::ServerInfo;
    std::string response;
    get((secure ? "https://" : "http://") + authority + "/api/info", true, stopRequested, &response);
    Answer answer = connection_help::readHttpAnswer(response);
    if (!useSSL && answer.httpStatus == 0)
    {
        std::string ignored;
        answer.speaksTls = get("https://" + authority + "/", false, stopRequested, &ignored) == CURLE_OK;
    }
    return answer;
}
}

void judgeFailedConnection(CURL *connection, CURLcode result, const std::string &websocketUrl, const std::atomic_bool &stopRequested)
{
    const bool useSSL = websocketUrl.rfind("wss://", 0) == 0;
    const size_t start = websocketUrl.find("://") + 3;
    const std::string authority = websocketUrl.substr(start, websocketUrl.find('/', start) - start);

    const Attempt attempt = describe(connection, result, useSSL);
    Check check;
    connection_help::firstLook(attempt, check);
    const Answer answer = ask(check, useSSL, authority, stopRequested);
    if (stopRequested) return;
    const auto verdict = connection_help::conclude(attempt, check, answer);
    ConnectionHelp::reportFailure(verdict.cause, false,
                                  {answer.httpStatus ? answer.httpStatus : attempt.httpStatus, attempt.transportError, attempt.tlsError, 0, 0});
}
