#pragma once

#include <cstdint>
#include <string>

#include "cause.hpp"

/**
 * Turns one failed connection attempt into one cause (ATT-2064). Free of hardware and network code: the caller
 * collects what the WebSocket client reported, runs the follow-up check `firstLook` asks for, and passes the answer
 * to `conclude`.
 */
namespace connection_help
{
    // What the WebSocket client knows about a failed attempt. Numbers as ESP-IDF reports them.
    struct Attempt
    {
        bool useSSL = false;
        // The client reported "connected", but no valid WebSocket frame ever arrived. Happens with a redirect, which
        // esp_websocket_client takes for a success.
        bool opened = false;
        int transportError = 0; // esp_err_t of esp-tls (0x80xx); 0 = TCP and TLS were fine
        int tlsError = 0;       // mbedTLS error, positive
        uint32_t certificateFlags = 0; // MBEDTLS_X509_BADCERT_*
        int socketError = 0;    // errno
        int httpStatus = 0;     // only meaningful when transportError is 0
    };

    // The follow-up check a failed attempt needs before the cause is known.
    enum class Check : uint8_t
    {
        None,
        ServerInfo, // GET /api/info over the same address, port and certificate
        PlainHttp,  // the same without TLS: does a TLS attempt talk to a plain HTTP port?
    };

    // The answer to a follow-up check. An HTTP answer has a status; everything else is empty.
    struct Answer
    {
        int httpStatus = 0;
        bool attraccess = false;
        bool redirectsToHttps = false;
        bool speaksTls = false; // plain attempts only: the port answered a TLS greeting
    };

    struct Verdict
    {
        Cause cause = Cause::None;
        // Only a real verification error may move the search on to the next certificate authority.
        bool certificateError = false;
        // No certificate authority helps: the certificate is made out to another name.
        bool wrongName = false;
        // The server's network answered, so neither a new Wi-Fi association nor a restart can help.
        bool networkWorks = false;
    };

    constexpr int TLS_CANNOT_RESOLVE_HOSTNAME = 0x8001;
    constexpr int TLS_CONNECTION_TIMEOUT = 0x8006;
    constexpr int TLS_HANDSHAKE_FAILED = 0x801A;
    constexpr int MBEDTLS_CERT_VERIFY_FAILED = 0x2700;
    constexpr int MBEDTLS_FATAL_ALERT = 0x7780;
    constexpr uint32_t CERTIFICATE_NAME_MISMATCH = 0x04;

    constexpr bool isServerDown(int httpStatus)
    {
        // 520-526: a CDN in front of the server cannot reach it.
        return (httpStatus >= 502 && httpStatus <= 504) || (httpStatus >= 520 && httpStatus <= 526);
    }

    constexpr bool isCertificateError(const Attempt &attempt)
    {
        return attempt.useSSL && (attempt.tlsError == MBEDTLS_CERT_VERIFY_FAILED || attempt.certificateFlags != 0);
    }

    // The verdict so far, and the check that settles it.
    inline Verdict firstLook(const Attempt &attempt, Check &check)
    {
        check = Check::None;
        if (attempt.transportError == 0)
        {
            if (!attempt.opened && isServerDown(attempt.httpStatus)) return {.cause = Cause::ServerDown, .networkWorks = true};
            check = Check::ServerInfo;
            return {.cause = Cause::Unreachable};
        }
        if (attempt.opened)
        {
            check = Check::ServerInfo;
            return {.cause = Cause::Unreachable};
        }
        if (isCertificateError(attempt))
            return {.cause = Cause::Certificate,
                    .certificateError = true,
                    .wrongName = (attempt.certificateFlags & CERTIFICATE_NAME_MISMATCH) != 0,
                    .networkWorks = true};
        if (attempt.transportError == TLS_CANNOT_RESOLVE_HOSTNAME) return {.cause = Cause::Address};
        if (attempt.useSSL && attempt.transportError == TLS_HANDSHAKE_FAILED)
        {
            // A TLS server that refuses the greeting does not know the host name (Caddy, Traefik).
            if (attempt.tlsError == MBEDTLS_FATAL_ALERT) return {.cause = Cause::Address, .networkWorks = true};
            check = Check::PlainHttp;
        }
        // Some plain HTTP servers wait silently for more when they get a TLS greeting.
        if (attempt.useSSL && attempt.transportError == TLS_CONNECTION_TIMEOUT) check = Check::PlainHttp;
        return {.cause = Cause::Unreachable};
    }

    inline Verdict conclude(const Attempt &attempt, Check check, const Answer &answer)
    {
        Check needed;
        const Verdict first = firstLook(attempt, needed);
        if (check == Check::None) return first;
        if (check == Check::PlainHttp)
            return answer.httpStatus != 0 ? Verdict{.cause = Cause::SslMismatch, .networkWorks = true} : first;

        if (!attempt.useSSL && (answer.speaksTls || answer.redirectsToHttps))
            return {.cause = Cause::SslMismatch, .networkWorks = true};
        if (isServerDown(answer.httpStatus)) return {.cause = Cause::ServerDown, .networkWorks = true};
        // The WebSocket opened and Attraccess is there: what gets lost is the reader protocol on top.
        if (answer.attraccess)
            return {.cause = attempt.opened ? Cause::SessionFailed : Cause::ProxyWebsocket, .networkWorks = true};
        if (answer.httpStatus != 0) return {.cause = Cause::Address, .networkWorks = true};
        return {.cause = Cause::Unreachable, .networkWorks = attempt.httpStatus != 0};
    }

    // Reads the answer to GET /api/info, as far as it has arrived.
    inline Answer readHttpAnswer(const std::string &response)
    {
        Answer answer;
        if (response.rfind("HTTP/", 0) != 0) return answer;
        const size_t space = response.find(' ');
        if (space == std::string::npos || response.size() < space + 4) return answer;
        for (size_t i = space + 1; i < space + 4; ++i)
        {
            if (response[i] < '0' || response[i] > '9') return answer;
            answer.httpStatus = answer.httpStatus * 10 + (response[i] - '0');
        }

        const size_t headerEnd = response.find("\r\n\r\n");
        const std::string header = response.substr(0, headerEnd);
        for (size_t line = header.find("\r\n"); line != std::string::npos; line = header.find("\r\n", line + 2))
        {
            std::string start = header.substr(line + 2, 32);
            for (char &c : start)
                if (c >= 'A' && c <= 'Z') c += 'a' - 'A';
            if (start.rfind("location:", 0) != 0) continue;
            const size_t value = start.find_first_not_of(" \t", 9);
            answer.redirectsToHttps = value != std::string::npos && start.compare(value, 8, "https://") == 0 &&
                                      answer.httpStatus >= 300 && answer.httpStatus < 400;
        }
        answer.attraccess = answer.httpStatus == 200 && headerEnd != std::string::npos &&
                            response.find("\"Attraccess API\"", headerEnd) != std::string::npos;
        return answer;
    }

    // The smallest TLS greeting every TLS server answers, with a greeting of its own or with an alert.
    constexpr uint8_t TLS_GREETING[] = {
        0x16, 0x03, 0x01, 0x00, 0x2f,       // handshake record, 47 bytes
        0x01, 0x00, 0x00, 0x2b, 0x03, 0x03, // ClientHello, 43 bytes, TLS 1.2
        0x41, 0x74, 0x74, 0x72, 0x61, 0x63, 0x74, 0x61, 0x70, 0x20, 0x63, 0x6f, 0x6e, 0x6e, 0x65, 0x63, // "random"
        0x74, 0x69, 0x6f, 0x6e, 0x20, 0x68, 0x65, 0x6c, 0x70, 0x20, 0x63, 0x68, 0x65, 0x63, 0x6b, 0x21,
        0x00,                               // no session
        0x00, 0x04, 0xc0, 0x2f, 0xc0, 0x2b, // ECDHE-RSA/ECDSA-AES128-GCM
        0x01, 0x00,                         // no compression
    };

    constexpr bool isTlsAnswer(const uint8_t *data, size_t length)
    {
        return length >= 2 && (data[0] == 0x15 || data[0] == 0x16) && data[1] == 0x03;
    }
}
