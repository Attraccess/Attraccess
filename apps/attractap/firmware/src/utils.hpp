#pragma once

#include <cstdint>
#include <ctime>
#include <string>

#ifndef ATTRACTAP_HOST
#include "driver/i2c_master.h"
#else
using i2c_master_bus_handle_t = void *;
using i2c_master_dev_handle_t = void *;
#endif

/**
 * Shared I2C bus clock (Hz): 400 kHz Fast Mode, which GT911 touch, PN532 NFC and
 * the PCA9555 IO expander all support. Readers have shipped with it since
 * ATT-554 (#1333): the 100 kHz revert made there while isolating the reader-21
 * bus wedge was undone in the same PR, and I2CBusGuard keeps transactions on
 * the shared bus from interleaving. Every device on the bus gets this clock
 * through addSharedI2CDevice().
 */
static constexpr uint32_t ATTRACTAP_I2C_CLOCK_HZ = 400000;

/**
 * Per-transaction I2C timeout, parity with the old Wire.setTimeOut(50):
 * prevents a stuck slave from stalling a task indefinitely.
 */
static constexpr int ATTRACTAP_I2C_XFER_TIMEOUT_MS = 50;

/**
 * Shared I2C master bus (i2c_master driver). One physical bus on every
 * variant except the Touch P4 (its PN532 has a bus of its own, below): PN532
 * NFC, touch controller and IO expander all hang off it.
 * initSharedI2CBus() must run once in app_main before any device is added;
 * the clock is configured per device in addSharedI2CDevice (the new driver
 * has no bus-global clock, which retires the old "library X reset my bus
 * clock" workarounds for good).
 */
bool initSharedI2CBus(int sda, int scl);
i2c_master_bus_handle_t getSharedI2CBus();
i2c_master_dev_handle_t addSharedI2CDevice(uint8_t address7bit, uint32_t sclSpeedHz = ATTRACTAP_I2C_CLOCK_HZ);

/**
 * The PN532's bus. The shared bus everywhere but on the Touch P4, which has a second one for it: there a
 * stretched or wedged NFC transaction does not hold up touch and expander.
 */
#ifdef ATTRACTAP_BOARD_TOUCH_P4
bool initNfcI2CBus(int sda, int scl);
i2c_master_dev_handle_t addNfcI2CDevice(uint8_t address7bit);
#else
inline i2c_master_dev_handle_t addNfcI2CDevice(uint8_t address7bit) { return addSharedI2CDevice(address7bit); }
#endif

std::string hexToString(const uint8_t *uid, uint8_t uidLength);
bool stringToHexArray(const std::string &hexString, uint8_t *array, uint8_t arrayLength);

// In-place ASCII whitespace trim (replacement for Arduino String::trim()).
void trimString(std::string &s);

/**
 * Global lock serializing all traffic on the shared I2C bus.
 *
 * PN532 (NfcTask), GT911 touch (LvglTask) and the IO expander (main loop /
 * LVGL callbacks) share one physical bus but run on different FreeRTOS tasks
 * since ATT-554. TwoWire's internal lock only serializes single transactions;
 * a PN532 conversation (write command, poll ready, read frame — with clock
 * stretching in between) interleaved with GT911/IO-expander transactions can
 * wedge the ESP-IDF I2C driver: a field coredump showed LvglTask stuck inside
 * an I2C read holding the TwoWire lock, NfcTask blocked forever on that lock
 * while holding its NFC op mutex, and loopTask blocked on lv_lock until the
 * task watchdog rebooted the reader.
 *
 * Rules:
 * - Hold the lock for one complete logical transaction/conversation
 *   (full PN532 command+response exchange, one GT911 point read, one IO
 *   expander register access).
 * - The lock is strictly a LEAF lock: while holding it, never take lv_lock,
 *   never fire application callbacks, never block on queues/other mutexes.
 * - Recursive, so nested NFC calls (e.g. the card detection callback calling
 *   enableCardDetection() while NFC::loop() holds the lock) are safe on the same task.
 */
class I2CBusLock
{
public:
    // Must run before any secondary task can touch the bus (called from setup()
    // in main.cpp right after Wire.begin()).
    static void init();
    static void lock();
    static void unlock();
};

// RAII guard for I2CBusLock — every exit path releases the bus.
class I2CBusGuard
{
public:
    I2CBusGuard() { I2CBusLock::lock(); }
    ~I2CBusGuard() { I2CBusLock::unlock(); }
    I2CBusGuard(const I2CBusGuard &) = delete;
    I2CBusGuard &operator=(const I2CBusGuard &) = delete;
};

// I2CBusGuard's counterpart for the PN532's bus: same rules, a lock of its own where the bus is one of its own.
#ifdef ATTRACTAP_BOARD_TOUCH_P4
class NfcBusGuard
{
public:
    NfcBusGuard();
    ~NfcBusGuard();
    NfcBusGuard(const NfcBusGuard &) = delete;
    NfcBusGuard &operator=(const NfcBusGuard &) = delete;
};
#else
using NfcBusGuard = I2CBusGuard;
#endif

/**
 * @brief Recover a stuck I2C bus by bit-banging 9 SCL clock pulses then a STOP.
 *
 * Releases any I2C slave that is holding SDA low mid-transaction (common after a
 * firmware flash or crash resets the ESP32 master without power-cycling slaves).
 * Pins are left ready for the i2c_master driver to reclaim immediately after.
 *
 * @param sda SDA GPIO number
 * @param scl SCL GPIO number
 * @return false if a line is still held low: a slave stuck that way (for example
 *         a PN532 written to while it held an unread answer) only recovers when
 *         the reader loses power.
 */
bool recoverI2CBus(int sda, int scl);

/**
 * @brief Convert milliseconds to a time string in the format "HH:MM:SS"
 * @param millis The milliseconds to convert
 * @return The time string
 */
std::string millisToTimeString(double millis);

/**
 * @brief Convert a UTC time_t to a time string in the format "DD.MM. HH:MM"
 * @param time The time_t (UTC) to convert
 * @param utcOffsetMinutes Minutes east of UTC to apply before formatting (0 = render UTC)
 * @return The time string
 */
std::string timeToTimeString(time_t time, int utcOffsetMinutes = 0);

/**
 * @brief Parse an ISO8601 datetime string (e.g. "2025-10-16T12:34:56Z" or with offset) to time_t (UTC)
 *
 * Supported examples:
 * - "YYYY-MM-DDTHH:MM:SSZ"
 * - "YYYY-MM-DDTHH:MM:SS.sssZ"
 * - "YYYY-MM-DDTHH:MM:SS+HH:MM" / "YYYY-MM-DDTHH:MM:SS-HH:MM"
 * - Same with optional fractional seconds
 *
 * Returns (time_t)-1 on parse failure.
 */
time_t parseIso8601ToTimeT(const std::string &iso8601);

/**
 * @brief Translate a machine error key from the server into a human-readable
 * German message for display on the reader (ATT-144).
 *
 * Known keys map to fixed German strings; unknown values (including free-form
 * server messages) are returned unchanged so the raw error is still surfaced.
 * Strings use German umlauts where appropriate; the reader fonts include the
 * required Latin-1 glyphs.
 *
 * @param errorKey The error key/string received from the server
 * @return Human-readable German error message
 */
std::string translateReaderError(const std::string &errorKey);
