#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "sensor_report.hpp"

#include <ArduinoJson.h>
#include <map>

#include "../../platform.hpp"
#include "../../utils.hpp"
#include "board.hpp"
#include "expander.hpp"
#include "logic/sensors.hpp"
#include "radio.hpp"

namespace
{
    // A sensor is added to the bus when first asked for; the command runs on one task at a time.
    i2c_master_dev_handle_t device(uint8_t address)
    {
        static std::map<uint8_t, i2c_master_dev_handle_t> devices;
        auto found = devices.find(address);
        if (found == devices.end()) found = devices.emplace(address, addSharedI2CDevice(address)).first;
        return found->second;
    }

    bool readRegisters(uint8_t address, uint8_t reg, uint8_t *data, size_t length)
    {
        i2c_master_dev_handle_t dev = device(address);
        if (!dev) return false;
        I2CBusGuard busGuard;
        return i2c_master_transmit_receive(dev, &reg, 1, data, length, ATTRACTAP_I2C_XFER_TIMEOUT_MS) == ESP_OK;
    }

    bool writeRegisters(uint8_t address, const uint8_t *data, size_t length)
    {
        i2c_master_dev_handle_t dev = device(address);
        if (!dev) return false;
        I2CBusGuard busGuard;
        return i2c_master_transmit(dev, data, length, ATTRACTAP_I2C_XFER_TIMEOUT_MS) == ESP_OK;
    }

    void wait(uint32_t ms) { delay(ms); }
}

namespace board
{
    std::string sensorReportJson()
    {
        JsonDocument doc;
        uint8_t inputs = 0;
        if (expander::readInputs(inputs))
        {
            doc["dc"] = (inputs & (1u << EXP_DC_PRESENT)) != 0;
            doc["poe"] = (inputs & (1u << EXP_POE_PRESENT)) != 0;
            // Low while the reader is on its dock.
            doc["dock"] = (inputs & (1u << EXP_DOCK_N)) == 0;
        }
        else
            doc["expander"] = "not present";

        const auto proximity = TouchP4::readProximity(readRegisters, writeRegisters, wait);
        if (proximity.present)
        {
            doc["proximity"] = proximity.proximity;
            doc["ambientLight"] = proximity.ambient;
        }
        else
            doc["proximity"] = "not present";

        const auto acceleration = TouchP4::readAccelerometer(readRegisters, writeRegisters, wait);
        if (acceleration.present)
        {
            JsonObject values = doc["accelerometer"].to<JsonObject>();
            values["x"] = acceleration.x;
            values["y"] = acceleration.y;
            values["z"] = acceleration.z;
        }
        else
            doc["accelerometer"] = "not present";

        float celsius = 0;
        if (chipTemperature(celsius)) doc["chipTemperatureC"] = celsius;
        const auto current = limits();
        const auto supply = powerSource();
        JsonObject limit = doc["limits"].to<JsonObject>();
        limit["supply"] = !supply.known() ? "unknown" : supply.usbOnly() ? "usb" : "dc/poe";
        limit["ledPercent"] = current.ledPercent;
        limit["backlightPercent"] = current.backlightPercent;
        limit["buzzer"] = current.buzzer;
        doc["ethernetPhy"] = phyFound() ? "found" : phyMissing() ? "not found" : "not checked";
        doc["c5Version"] = radio::state() == radio::State::Failed ? "not answering" : radio::c5Version();
        doc["c5Embedded"] = radio::embeddedVersion();

        std::string json;
        serializeJson(doc, json);
        return json;
    }
}

#endif
