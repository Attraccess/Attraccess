#pragma once

// Readings of the Touch P4's tamper sensors and inputs, for the serial command only: no alarm, nothing goes to the
// server. A part that does not answer reads "not present" (the accelerometer is not fitted on the first boards).
// Register access is passed in, so tests/touch-p4 runs this without hardware.

#include <cstddef>
#include <cstdint>
#include <functional>

namespace TouchP4
{
    constexpr uint8_t LIS2DH12_ADDRESS = 0x19;
    constexpr uint8_t VCNL4040_ADDRESS = 0x60;

    // Reads `length` bytes from register `reg` of the device at `address`; false when it does not answer.
    using RegisterRead = std::function<bool(uint8_t address, uint8_t reg, uint8_t *data, size_t length)>;
    using RegisterWrite = std::function<bool(uint8_t address, const uint8_t *data, size_t length)>;

    struct Accelerometer
    {
        bool present = false;
        // Left-justified 12-bit values at +-2 g: 1 g is about 16000.
        int16_t x = 0, y = 0, z = 0;
    };

    struct Proximity
    {
        bool present = false;
        uint16_t proximity = 0;
        uint16_t ambient = 0;
    };

    inline Accelerometer readAccelerometer(const RegisterRead &read, const RegisterWrite &write,
                                           const std::function<void(uint32_t)> &wait)
    {
        Accelerometer out;
        uint8_t id = 0;
        if (!read(LIS2DH12_ADDRESS, 0x0F, &id, 1) || id != 0x33) return out;
        // 100 Hz, all axes (CTRL_REG1), then one sample period.
        const uint8_t on[] = {0x20, 0x57};
        if (!write(LIS2DH12_ADDRESS, on, sizeof(on))) return out;
        wait(20);
        uint8_t raw[6] = {};
        // OUT_X_L with the auto-increment bit.
        if (!read(LIS2DH12_ADDRESS, 0x28 | 0x80, raw, sizeof(raw))) return out;
        out.present = true;
        out.x = static_cast<int16_t>(raw[0] | (raw[1] << 8));
        out.y = static_cast<int16_t>(raw[2] | (raw[3] << 8));
        out.z = static_cast<int16_t>(raw[4] | (raw[5] << 8));
        return out;
    }

    inline Proximity readProximity(const RegisterRead &read, const RegisterWrite &write,
                                   const std::function<void(uint32_t)> &wait)
    {
        Proximity out;
        uint8_t raw[2] = {};
        if (!read(VCNL4040_ADDRESS, 0x0C, raw, 2) || raw[0] != 0x86 || raw[1] != 0x01) return out;
        // ALS_CONF (ambient light on) and PS_CONF1/2 (proximity on, 16-bit); registers are low byte first.
        const uint8_t ambientOn[] = {0x00, 0x00, 0x00};
        const uint8_t proximityOn[] = {0x03, 0x00, 0x08};
        if (!write(VCNL4040_ADDRESS, ambientOn, sizeof(ambientOn)) ||
            !write(VCNL4040_ADDRESS, proximityOn, sizeof(proximityOn)))
            return out;
        wait(100);
        if (!read(VCNL4040_ADDRESS, 0x08, raw, 2)) return out;
        out.proximity = static_cast<uint16_t>(raw[0] | (raw[1] << 8));
        if (!read(VCNL4040_ADDRESS, 0x09, raw, 2)) return out;
        out.ambient = static_cast<uint16_t>(raw[0] | (raw[1] << 8));
        out.present = true;
        return out;
    }
}
