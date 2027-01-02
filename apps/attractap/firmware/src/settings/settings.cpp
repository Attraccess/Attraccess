#include "settings.hpp"
#include "../state/language.hpp"
#include "../state/state.hpp"
#include <mutex>
#include <string>

#ifdef ATTRACTAP_HOST
#include <random>
#else
#include "esp_random.h"
#endif

// Beeper state of a reader without a saved device.beeper setting. Lab and
// test builds turn it off with -DATTRACTAP_BEEPER_DEFAULT=OFF.
#ifndef ATTRACTAP_BEEPER_DEFAULT
#define ATTRACTAP_BEEPER_DEFAULT 1
#endif

// The screen saves settings on its own task while the main loop and the WebSocket tasks read them.
static std::mutex mutex;

KVStore Settings::preferences;
Logger Settings::logger("Settings");

DeviceConfig Settings::_deviceConfig;
NetworkConfig Settings::_networkConfig;
AttraccessApiConfig Settings::_attraccessApiConfig;
std::string Settings::_cachedDefaultLanguage;
std::string Settings::_hostname;

// Readers before 2.6.0 may still hold the retired API token in NVS. Nothing reads it any more; wipe it.
void Settings::eraseRetiredTokenKeys()
{
    preferences.begin("settings", false);
    preferences.remove("api.key");
    preferences.remove("api.readerId");
    preferences.end();
}

void Settings::setup()
{
    logger.info("Setting up...");

    // load settings from preferences
    preferences.begin("settings", true);

    _deviceConfig.passCode = preferences.getString("device.passCode", NO_PIN);
    _deviceConfig.beeperEnabled = preferences.getBool("device.beeper", ATTRACTAP_BEEPER_DEFAULT != 0);
    _deviceConfig.ledBrightness = preferences.getUChar("device.ledBrt", 255);

    _networkConfig.ssid = preferences.getString("wifi.ssid", "");
    _networkConfig.password = preferences.getString("wifi.pass", "");

    _attraccessApiConfig.hostname = preferences.getString("api.host", "");
    _attraccessApiConfig.port = preferences.getUShort("api.port", 0);
    _attraccessApiConfig.useSSL = preferences.getBool("api.useSSL", false);

    _cachedDefaultLanguage = Language::supported(preferences.getString("api.language"), "");

    _hostname = preferences.getString("hostname", "");

    preferences.end();
    eraseRetiredTokenKeys();
    State::setDefaultLanguage(_cachedDefaultLanguage);

    logger.info("Setup complete.");
}

DeviceConfig Settings::getDeviceConfig()
{
    std::lock_guard<std::mutex> lock(mutex);
    return _deviceConfig;
}

void Settings::setDevicePin(const std::string &passCode)
{
    std::lock_guard<std::mutex> lock(mutex);
    logger.info("Setting device pin...");
    _deviceConfig.passCode = passCode;
    preferences.begin("settings", false);
    preferences.putString("device.passCode", passCode);
    preferences.end();
    logger.info("Device pin set.");
}

void Settings::setBeeperEnabled(bool beeperEnabled)
{
    std::lock_guard<std::mutex> lock(mutex);
    logger.info("Saving device config...");
    _deviceConfig.beeperEnabled = beeperEnabled;
    preferences.begin("settings", false);
    preferences.putBool("device.beeper", beeperEnabled);
    preferences.end();
    logger.info("Device beeper enabled set.");
}

uint8_t Settings::getLedBrightness()
{
    std::lock_guard<std::mutex> lock(mutex);
    return _deviceConfig.ledBrightness;
}

void Settings::setLedBrightness(uint8_t brightness)
{
    std::lock_guard<std::mutex> lock(mutex);
    logger.info("Saving LED brightness...");
    _deviceConfig.ledBrightness = brightness;
    preferences.begin("settings", false);
    preferences.putUChar("device.ledBrt", brightness);
    preferences.end();
    logger.info("LED brightness set.");
}

NetworkConfig Settings::getNetworkConfig()
{
    std::lock_guard<std::mutex> lock(mutex);
    return _networkConfig;
}

void Settings::saveNetworkConfig(const std::string &ssid, const std::string &password)
{
    std::lock_guard<std::mutex> lock(mutex);
    logger.info("Saving network config...");
    preferences.begin("settings", false);

    preferences.putString("wifi.ssid", ssid);
    _networkConfig.ssid = ssid;

    preferences.putString("wifi.pass", password);
    _networkConfig.password = password;

    preferences.end();
}

AttraccessApiConfig Settings::getAttraccessApiConfig()
{
    std::lock_guard<std::mutex> lock(mutex);
    return _attraccessApiConfig;
}

void Settings::saveAttraccessApiConfig(const std::string &hostname, uint16_t port, bool useSSL)
{
    std::lock_guard<std::mutex> lock(mutex);
    logger.info("Saving attraccess api config...");
    preferences.begin("settings", false);

    preferences.putString("api.host", hostname);
    _attraccessApiConfig.hostname = hostname;

    preferences.putUShort("api.port", port);
    _attraccessApiConfig.port = port;

    preferences.putBool("api.useSSL", useSSL);
    _attraccessApiConfig.useSSL = useSSL;

    preferences.end();
}

void Settings::saveDefaultLanguage(const std::string &language)
{
    std::lock_guard<std::mutex> lock(mutex);
    // Missing or malformed protocol fields must not erase a learned default.
    if ((language != "en" && language != "de") || language == _cachedDefaultLanguage) return;
    preferences.begin("settings", false);
    const bool saved = preferences.putString("api.language", language) != 0;
    preferences.end();
    if (saved) _cachedDefaultLanguage = language;
    else logger.error("Could not cache the API default language.");
}

std::string Settings::getHostname()
{
    std::lock_guard<std::mutex> lock(mutex);
    if (_hostname.empty())
    {
        // Same range as Arduino random(1000, 9999): 1000..9998
        #ifdef ATTRACTAP_HOST
        std::string randomSuffix = "desktop";
        #else
        std::string randomSuffix = std::to_string(1000 + (esp_random() % 8999));
        #endif
        _hostname = std::string(FIRMWARE_FRIENDLY_NAME) + "-" + FIRMWARE_VARIANT_FRIENDLY_NAME + "-" + randomSuffix;
        preferences.begin("settings", false);
        preferences.putString("hostname", _hostname);
        preferences.end();
    }

    return _hostname;
}
