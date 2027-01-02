// Sensor readings, with the accelerometer (U702) missing as on the first boards.
#include <cstring>

#include "board/touch_p4/logic/sensors.hpp"
#include "check.hpp"

using namespace TouchP4;

int main()
{
    bool accelerometerFitted = false;
    const RegisterRead read = [&](uint8_t address, uint8_t reg, uint8_t *data, size_t length) {
        std::memset(data, 0, length);
        if (address == LIS2DH12_ADDRESS)
        {
            if (!accelerometerFitted) return false;
            if (reg == 0x0F) data[0] = 0x33;
            if (reg == (0x28 | 0x80)) data[5] = 0x40;
            return true;
        }
        if (reg == 0x0C) { data[0] = 0x86; data[1] = 0x01; }
        if (reg == 0x08) { data[0] = 0x34; data[1] = 0x12; }
        if (reg == 0x09) data[0] = 7;
        return true;
    };
    const RegisterWrite write = [&](uint8_t address, const uint8_t *, size_t) {
        return address != LIS2DH12_ADDRESS || accelerometerFitted;
    };
    const auto wait = [](uint32_t) {};

    CHECK(!readAccelerometer(read, write, wait).present);
    const Proximity proximity = readProximity(read, write, wait);
    CHECK(proximity.present && proximity.proximity == 0x1234 && proximity.ambient == 7);

    accelerometerFitted = true;
    const Accelerometer acceleration = readAccelerometer(read, write, wait);
    CHECK(acceleration.present && acceleration.z == 0x4000 && acceleration.x == 0);

    // Nothing on the bus at all.
    const RegisterRead silent = [](uint8_t, uint8_t, uint8_t *, size_t) { return false; };
    CHECK(!readProximity(silent, write, wait).present);
    CHECK(!readAccelerometer(silent, write, wait).present);
    return failures ? 1 : 0;
}
