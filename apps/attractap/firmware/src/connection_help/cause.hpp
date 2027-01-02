#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

/**
 * Why a reader has no working connection to its server (ATT-2064). One cause at a time; the screen, the LED ring,
 * the serial protocol and the web wizard all speak about the same list.
 */
namespace connection_help
{
    enum class Cause : uint8_t
    {
        None,
        Network,         // no Wi-Fi or Ethernet link, or no address
        Address,         // the name does not resolve, or something other than Attraccess answers
        Unreachable,     // nothing answers
        ProxyWebsocket,  // Attraccess answers, the WebSocket upgrade does not get through
        ServerDown,      // a proxy answers that Attraccess behind it does not
        SslMismatch,     // the "Use SSL" switch does not match the server's port
        Certificate,     // the server's certificate is not trusted
        ServerUntrusted, // the reader is paired with another server
        SessionFailed,   // the connection opens, the secure session does not
        ReaderModule,    // the card reader module does not answer (not a connection problem)
    };

    constexpr Cause ALL_CAUSES[] = {Cause::Network, Cause::Address, Cause::Unreachable, Cause::ProxyWebsocket,
                                    Cause::ServerDown, Cause::SslMismatch, Cause::Certificate, Cause::ServerUntrusted,
                                    Cause::SessionFailed, Cause::ReaderModule};

    // Stable: the code is part of the reader protocol (api.status.get) and the anchor of the documentation section
    // that printed and scanned QR codes open. Never rename one.
    constexpr const char *code(Cause cause)
    {
        switch (cause)
        {
        case Cause::Network: return "network";
        case Cause::Address: return "address";
        case Cause::Unreachable: return "unreachable";
        case Cause::ProxyWebsocket: return "proxy-websocket";
        case Cause::ServerDown: return "server-down";
        case Cause::SslMismatch: return "ssl-mismatch";
        case Cause::Certificate: return "certificate";
        case Cause::ServerUntrusted: return "server-untrusted";
        case Cause::SessionFailed: return "session-failed";
        case Cause::ReaderModule: return "reader-module";
        case Cause::None: break;
        }
        return "none";
    }

    // How often the Lite's ring blinks red for this cause (0: no signal).
    constexpr uint8_t blinkCount(Cause cause)
    {
        switch (cause)
        {
        case Cause::Unreachable:
        case Cause::ServerDown: return 1;
        case Cause::ProxyWebsocket:
        case Cause::Address:
        case Cause::SslMismatch:
        case Cause::SessionFailed:
        case Cause::ServerUntrusted: return 2;
        case Cause::Certificate: return 3;
        case Cause::Network: return 4;
        case Cause::ReaderModule: return 5;
        case Cause::None: break;
        }
        return 0;
    }

    // The documentation section of a cause, in the language the reader shows.
    inline std::string helpUrl(Cause cause, const std::string &language)
    {
        return std::string("https://docs.attraccess.com/") + (language == "de" ? "de" : "en") +
               "/attractap/connection-help#" + code(cause);
    }
}
