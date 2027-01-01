#include "serialCommandHandler.hpp"

#ifndef ATTRACTAP_HOST

#include <ArduinoJson.h>
#include <lwip/inet.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <unistd.h>
#include <string>

#include "../connection_help/connection_help.hpp"
#include "../rfid/reader_module.hpp"
#include "../settings/reader_credentials.hpp"
#include "../settings/settings.hpp"
#include "../network/wifi/wifi.hpp"
#include "../state/state.hpp"
#include "../utils.hpp"
#include "../platform.hpp"
#include "task_stats.hpp"
#ifndef ATTRACTAP_SECURE_PROFILE
#include "console_io.hpp"
#endif
#ifdef ATTRACTAP_TEST_HOOKS
#include "../testhooks/test_hooks.hpp"
#endif

Logger SerialCommandHandler::logger("SerialCmd");
SerialCommandHandler::Channel *SerialCommandHandler::extraChannel = nullptr;
SerialCommandHandler::Channel *SerialCommandHandler::replyChannel = nullptr;

void SerialCommandHandler::setup()
{
    logger.info("Serial command handler ready");
#ifndef ATTRACTAP_SECURE_PROFILE
    inputBuffer.reserve(MAX_COMMAND_LENGTH);
#endif
}
#endif

void SerialCommandHandler::loop()
{
#ifndef ATTRACTAP_SECURE_PROFILE
    readConsole();
#endif

    if (extraChannel)
    {
        std::string line;
        while (extraChannel->nextLine(line))
        {
            replyChannel = extraChannel;
            processLine(line);
            replyChannel = nullptr;
        }
    }
}

void SerialCommandHandler::processLine(const std::string &line)
{
    std::string trimmed = line;
    trimString(trimmed);

    // Search for "CMND" in the line to handle cases where garbage characters prefix the command
    size_t cmndIndex = trimmed.find("CMND");
    if (cmndIndex == std::string::npos)
    {
        logger.errorf("Invalid command format (no CMND), %u bytes", static_cast<unsigned>(trimmed.size()));
        return;
    }

    // Extract everything from "CMND" onwards, removing any leading garbage
    trimmed = trimmed.substr(cmndIndex);
    trimString(trimmed);

    size_t firstSpace = trimmed.find(' ');
    if (firstSpace == std::string::npos)
    {
        logger.errorf("Invalid command format (no space), %u bytes", static_cast<unsigned>(trimmed.size()));
        return;
    }

    std::string remainder = trimmed.substr(firstSpace + 1);
    trimString(remainder);

    size_t secondSpace = remainder.find(' ');
    std::string topic = (secondSpace != std::string::npos) ? remainder.substr(0, secondSpace) : remainder;
    std::string payload = (secondSpace != std::string::npos) ? remainder.substr(secondSpace + 1) : "";

    trimString(topic);
    trimString(payload);

    if (topic.length() == 0)
    {
        logger.errorf("Invalid command format (no topic), %u bytes", static_cast<unsigned>(trimmed.size()));
        return;
    }

    // Payloads carry secrets (Wi-Fi password, PIN); never log them or raw lines.
    logger.infof("Handling command: %s", topic.c_str());
    handleCommand(topic, payload);
}

void SerialCommandHandler::sendJsonResponse(const std::string &topic, const std::string &payload)
{
    // Exact wire format "RESP <topic> <payload>\n" — the provisioning tooling parses it.
    if (replyChannel)
    {
        replyChannel->reply("RESP " + topic + " " + payload + "\n");
        return;
    }
#ifndef ATTRACTAP_SECURE_PROFILE
#if defined(ATTRACTAP_HOST) || CONFIG_ESP_CONSOLE_UART
    printf("RESP %s %s\n", topic.c_str(), payload.c_str()); // the UART driver blocks instead of dropping
#else
    console_io::writeReply(topic, payload);
#endif
#endif
}

void SerialCommandHandler::sendErrorResponse(const std::string &topic, const char *error)
{
    DynamicJsonDocument resp(128);
    resp["error"] = error ? error : "UNKNOWN_ERROR";
    std::string json;
    serializeJson(resp, json);
    sendJsonResponse(topic, json);
}

#ifndef ATTRACTAP_HOST

#include <ArduinoJson.h>
#include <lwip/inet.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#include "../settings/reader_credentials.hpp"
#include "../settings/settings.hpp"
#include "../network/wifi/wifi.hpp"
#include "../state/state.hpp"
#include "../utils.hpp"
#include "../platform.hpp"

bool SerialCommandHandler::pinIsSet()
{
    return Settings::getDeviceConfig().passCode != "0000";
}

bool SerialCommandHandler::validateNewCode(const char *code)
{
    if (!code)
    {
        return false;
    }
    size_t len = strlen(code);
    if (len != 4)
    {
        return false;
    }
    for (size_t i = 0; i < len; i++)
    {
        if (code[i] < '0' || code[i] > '9')
        {
            return false;
        }
    }
    return true;
}

bool SerialCommandHandler::ensureAuthorized(const char *codeFromPayload, std::string &errorOut)
{
    if (!pinIsSet())
    {
        return true;
    }

    if (!codeFromPayload)
    {
        errorOut = "MISSING_AUTH_CODE";
        return false;
    }

    if (replyChannel && !replyChannel->pinAttemptAllowed())
    {
        errorOut = "TOO_MANY_PIN_ATTEMPTS";
        return false;
    }

    if (Settings::getDeviceConfig().passCode != std::string(codeFromPayload))
    {
        if (replyChannel) replyChannel->pinRejected();
        errorOut = "INVALID_AUTH_CODE";
        return false;
    }

    return true;
}

std::string SerialCommandHandler::ipToString(const esp_ip4_addr_t &ip)
{
    char buf[16];
    snprintf(buf, sizeof(buf), IPSTR, IP2STR(&ip));
    return std::string(buf);
}

const char *SerialCommandHandler::encryptionTypeToString(wifi_auth_mode_t mode)
{
    switch (mode)
    {
    case WIFI_AUTH_OPEN:
        return "OPEN";
    case WIFI_AUTH_WEP:
        return "WEP";
    case WIFI_AUTH_WPA_PSK:
        return "WPA_PSK";
    case WIFI_AUTH_WPA2_PSK:
        return "WPA2_PSK";
    case WIFI_AUTH_WPA_WPA2_PSK:
        return "WPA_WPA2_PSK";
    case WIFI_AUTH_WPA2_ENTERPRISE:
        return "WPA2_ENTERPRISE";
    case WIFI_AUTH_WPA3_PSK:
        return "WPA3_PSK";
    case WIFI_AUTH_WPA2_WPA3_PSK:
        return "WPA2_WPA3_PSK";
    default:
        return "UNKNOWN";
    }
}

#endif

#ifndef ATTRACTAP_HOST

#include <ArduinoJson.h>
#include <lwip/inet.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#include "../settings/reader_credentials.hpp"
#include "../settings/settings.hpp"
#include "../network/wifi/wifi.hpp"
#include "../state/state.hpp"
#include "../utils.hpp"
#include "../platform.hpp"

void SerialCommandHandler::handleCommand(const std::string &topic, const std::string &payload)
{
    if (replyChannel && !replyChannel->commandAllowed(topic))
    {
        sendErrorResponse(topic, "NOT_ALLOWED");
        return;
    }

    bool hasPin = pinIsSet();

    StaticJsonDocument<512> payloadDoc;
    JsonObject payloadObj;
    if (payload.length() > 0)
    {
        auto err = deserializeJson(payloadDoc, payload);
        if (err)
        {
            sendErrorResponse(topic, "INVALID_PAYLOAD");
            return;
        }
        payloadObj = payloadDoc.as<JsonObject>();
    }
    else
    {
        payloadObj = payloadDoc.to<JsonObject>(); // empty object
    }

#ifdef ATTRACTAP_CRASH_TRIGGER
    if (topic == "debug.crash")
    {
        triggerCrash(payloadObj["stackBytes"] | 0u);
        return;
    }
#endif

#ifdef ATTRACTAP_BLE_BRIDGE
    if (topic == "heap") return sendHeapStatus(topic); // read-only, no PIN: release logs no heap (ATT-1315)
#endif

#ifdef ATTRACTAP_TASK_STATS
    // Debug and lab images only (run-time stats compiled in): per-task CPU table, no PIN like debug.crash.
    if (topic == "debug.stats")
    {
        if (TaskStats::log()) sendJsonResponse(topic, "{\"success\":true}");
        else sendErrorResponse(topic, "STATS_UNAVAILABLE");
        return;
    }
#endif

    if (topic == "auth.status.get")
    {
        DynamicJsonDocument resp(64);
        resp["pinIsSet"] = hasPin;

        std::string json;
        serializeJson(resp, json);
        sendJsonResponse(topic, json);
        return;
    }

    if (topic == "auth.code.set")
    {
        const char *newCode = payloadObj["newCode"].is<const char *>() ? payloadObj["newCode"].as<const char *>() : nullptr;
        const char *currentCode = payloadObj["currentCode"].is<const char *>() ? payloadObj["currentCode"].as<const char *>() : nullptr;

        if (!validateNewCode(newCode))
        {
            sendErrorResponse(topic, "INVALID_NEW_CODE");
            return;
        }

        if (hasPin)
        {
            std::string authError;
            if (!ensureAuthorized(currentCode, authError))
            {
                sendErrorResponse(topic, authError.c_str());
                return;
            }
        }

        Settings::setDevicePin(std::string(newCode));

        DynamicJsonDocument resp(64);
        resp["success"] = true;
        resp["pinIsSet"] = true;
        std::string json;
        serializeJson(resp, json);
        sendJsonResponse(topic, json);
        return;
    }

    if (!hasPin)
    {
        sendErrorResponse(topic, "PIN_NOT_SET");
        return;
    }

    const char *authCode = payloadObj["authCode"].is<const char *>() ? payloadObj["authCode"].as<const char *>() : nullptr;
    std::string authError;
    if (!ensureAuthorized(authCode, authError))
    {
        sendErrorResponse(topic, authError.c_str());
        return;
    }

    handleAuthorizedCommand(topic, payloadObj);
}
#endif

#ifndef ATTRACTAP_HOST

#include <ArduinoJson.h>
#include <lwip/inet.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#include "../settings/reader_credentials.hpp"
#include "../settings/settings.hpp"
#include "../network/wifi/wifi.hpp"
#include "../state/state.hpp"
#include "../utils.hpp"
#include "../platform.hpp"

// Why the reader is not connected (ATT-2064). `cause` is what the reader shows, `lastCause` the last failed attempt;
// both are the stable codes of connection_help/cause.hpp, the numbers are for support.
void SerialCommandHandler::addDiagnosis(JsonObject out)
{
    const ConnectionHelp::Snapshot help = ConnectionHelp::snapshot();
    out["cause"] = connection_help::code(help.shown);
    out["lastCause"] = connection_help::code(help.last);
    out["searchingCertificate"] = State::getWebsocketState().certSearching;
    out["readerModuleMissing"] = ReaderModule::missing();
    out["httpStatus"] = help.details.httpStatus;
    out["transportError"] = help.details.transportError;
    out["tlsError"] = help.details.tlsError;
    out["certificateFlags"] = help.details.certificateFlags;
    out["socketError"] = help.details.socketError;
}

void SerialCommandHandler::handleAuthorizedCommand(const std::string &topic, JsonObject payloadObj)
{
    if (topic == "network.status.get")
    {
        auto net = State::getNetworkState();

        DynamicJsonDocument resp(192);
        resp["wifi_connected"] = net.wifi_connected;
        resp["wifi_ssid"] = net.wifi_ssid;
        resp["wifi_ip"] = net.wifi_connected ? ipToString(net.wifi_ip) : "";
        resp["ethernet_connected"] = net.ethernet_connected;
        resp["ethernet_ip"] = net.ethernet_connected ? ipToString(net.ethernet_ip) : "";

        std::string json;
        serializeJson(resp, json);
        sendJsonResponse(topic, json);
        return;
    }

    if (topic == "network.wifi.ssids.get")
    {
        Wifi::startScan();
        uint32_t start = millis();
        while (Wifi::isScanning() && (millis() - start) < 10000)
        {
            vTaskDelay(pdMS_TO_TICKS(50));
        }

        if (Wifi::isScanning())
        {
            sendErrorResponse(topic, "WIFI_SCAN_TIMEOUT");
            return;
        }

        Wifi::WifiScanResult scan = Wifi::getKnownWifiNetworks();

        // Allocate roughly 96 bytes per network plus base
        DynamicJsonDocument resp(512 + (scan.count * 96));
        JsonArray arr = resp.to<JsonArray>();

        for (uint8_t i = 0; i < scan.count; i++)
        {
            JsonObject obj = arr.createNestedObject();
            obj["ssid"] = scan.networks[i].ssid;
            obj["rssi"] = scan.networks[i].rssi;
            obj["channel"] = scan.networks[i].channel;
            obj["encryption"] = encryptionTypeToString(scan.networks[i].encryptionType);
            obj["isOpen"] = scan.networks[i].isOpen;
        }

        std::string json;
        serializeJson(arr, json);
        sendJsonResponse(topic, json);
        return;
    }

    if (topic == "network.wifi.credentials.set")
    {
        const char *ssid = payloadObj["ssid"].is<const char *>() ? payloadObj["ssid"].as<const char *>() : nullptr;
        const char *password = payloadObj["password"].is<const char *>() ? payloadObj["password"].as<const char *>() : "";

        if (!ssid || strlen(ssid) == 0)
        {
            sendErrorResponse(topic, "INVALID_PAYLOAD");
            return;
        }

        Settings::saveNetworkConfig(std::string(ssid), std::string(password ? password : ""));
        Wifi::connectToNetwork(std::string(ssid), std::string(password ? password : ""));

        DynamicJsonDocument resp(64);
        resp["success"] = true;
        std::string json;
        serializeJson(resp, json);
        sendJsonResponse(topic, json);
        return;
    }

    if (topic == "api.status.get")
    {
        auto ws = State::getWebsocketState();
        auto api = State::getApiState();
        auto enrollment = State::getEnrollmentState();

        std::string status = "disconnected";
        if (ws.hostname.length() > 0 && ws.port > 0)
        {
            if (ws.connected)
            {
                status = api.authenticated ? "authenticated" : "connected";
                if (!api.authenticated && enrollment.pending && !enrollment.stale)
                {
                    status = "pending_approval";
                }
            }
            else
            {
                status = "connecting_websocket";
            }
        }

        DynamicJsonDocument resp(1024);
        resp["status"] = status;
        if (status == "pending_approval")
        {
            // Lets the web flasher offer an Approve button for readers without a screen. Lite readers
            // also report the colour pattern their LED ring shows.
            static const char *const colorNames[State::ENROLLMENT_COLOR_COUNT] = {"red", "green", "blue", "yellow", "white", "magenta"};
            resp["enrollmentCode"] = enrollment.code;
            resp["enrollmentRotatesInMs"] = enrollment.rotatesInMs;
            if (enrollment.lite && enrollment.hasPattern)
            {
                JsonArray pattern = resp.createNestedArray("enrollmentPattern");
                for (uint8_t i = 0; i < State::ENROLLMENT_PATTERN_LENGTH; i++)
                {
                    pattern.add(colorNames[enrollment.pattern[i] % State::ENROLLMENT_COLOR_COUNT]);
                }
            }
        }
        resp["hostname"] = ws.hostname;
        resp["port"] = ws.port;
        resp["useSSL"] = ws.useSSL;
        resp["deviceId"] = std::to_string(CredentialStore::load().readerId);
        resp["firmwareVersion"] = FIRMWARE_VERSION;
        resp["firmwareName"] = FIRMWARE_NAME;
        addDiagnosis(resp.createNestedObject("diagnosis"));

        std::string json;
        serializeJson(resp, json);
        sendJsonResponse(topic, json);
        return;
    }

    if (topic == "api.configuration.set")
    {
        const char *hostname = payloadObj["hostname"].is<const char *>() ? payloadObj["hostname"].as<const char *>() : nullptr;
        uint16_t port = payloadObj["port"] | 0;
        bool useSSL = payloadObj["useSSL"].is<bool>() ? payloadObj["useSSL"].as<bool>() : false;

        if (!hostname || strlen(hostname) == 0 || port == 0)
        {
            sendErrorResponse(topic, "INVALID_PAYLOAD");
            return;
        }

        Settings::saveAttraccessApiConfig(std::string(hostname), port, useSSL);

        DynamicJsonDocument resp(64);
        resp["success"] = true;
        std::string json;
        serializeJson(resp, json);
        sendJsonResponse(topic, json);
        return;
    }

#ifdef ATTRACTAP_TEST_HOOKS
    if (TestHooks::handleCommand(topic, payloadObj))
    {
        return;
    }
#endif

    sendErrorResponse(topic, "UNKNOWN_TOPIC");
}

#endif
