#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "expander.hpp"

#include "../../logger/logger.hpp"
#include "../../utils.hpp"

namespace
{
    constexpr uint8_t REG_INPUT = 0x00;
    constexpr uint8_t REG_OUTPUT = 0x01;
    constexpr uint8_t REG_CONFIG = 0x03;
    // 1 = input: P5 to P7.
    constexpr uint8_t DIRECTION = 0xE0;

    Logger logger("BoardExpander");
    i2c_master_dev_handle_t device = nullptr;
    // CS high; SCK, SDA low; panel and PHY in reset (P4 is 1 in the chip after power-up).
    uint8_t output = 0x01;
    uint8_t direction = DIRECTION;
    bool present = false;

    bool writeRegister(uint8_t reg, uint8_t value)
    {
        if (!device) return false;
        I2CBusGuard busGuard;
        const uint8_t frame[2] = {reg, value};
        return i2c_master_transmit(device, frame, sizeof(frame), ATTRACTAP_I2C_XFER_TIMEOUT_MS) == ESP_OK;
    }

    bool readRegister(uint8_t reg, uint8_t &value)
    {
        if (!device) return false;
        I2CBusGuard busGuard;
        return i2c_master_transmit_receive(device, &reg, 1, &value, 1, ATTRACTAP_I2C_XFER_TIMEOUT_MS) == ESP_OK;
    }

    // esp_io_expander: one 8-bit port, output register 1 = high, direction register 1 = input.
    esp_err_t adapterReadInput(esp_io_expander_handle_t, uint32_t *value)
    {
        uint8_t raw = 0;
        if (!readRegister(REG_INPUT, raw)) return ESP_FAIL;
        *value = raw;
        return ESP_OK;
    }
    esp_err_t adapterWriteOutput(esp_io_expander_handle_t, uint32_t value)
    {
        output = static_cast<uint8_t>(value);
        return writeRegister(REG_OUTPUT, output) ? ESP_OK : ESP_FAIL;
    }
    esp_err_t adapterReadOutput(esp_io_expander_handle_t, uint32_t *value)
    {
        *value = output;
        return ESP_OK;
    }
    esp_err_t adapterWriteDirection(esp_io_expander_handle_t, uint32_t value)
    {
        direction = static_cast<uint8_t>(value);
        return writeRegister(REG_CONFIG, direction) ? ESP_OK : ESP_FAIL;
    }
    esp_err_t adapterReadDirection(esp_io_expander_handle_t, uint32_t *value)
    {
        *value = direction;
        return ESP_OK;
    }

    esp_io_expander_t adapter = {};
}

namespace board::expander
{
    bool begin()
    {
        if (!device) device = addSharedI2CDevice(EXPANDER_ADDRESS);
        // Output levels first: switching the pins over must not glitch them.
        present = writeRegister(REG_OUTPUT, output) && writeRegister(REG_CONFIG, DIRECTION);
        if (!present) logger.error("IO expander not answering: no display init and no power sense");
        return present;
    }

    bool set(uint8_t pin, bool high)
    {
        I2CBusGuard busGuard;
        output = high ? (output | (1u << pin)) : (output & ~(1u << pin));
        return writeRegister(REG_OUTPUT, output);
    }

    bool readInputs(uint8_t &value)
    {
        // A chip that reset on its own is all inputs again: restore the outputs.
        uint8_t config = 0;
        if (!readRegister(REG_CONFIG, config)) return false;
        if (config != direction && !(writeRegister(REG_OUTPUT, output) && writeRegister(REG_CONFIG, direction)))
            return false;
        return readRegister(REG_INPUT, value);
    }

    esp_io_expander_handle_t handle()
    {
        adapter.config.io_count = 8;
        adapter.config.flags.dir_out_bit_zero = 1;
        adapter.read_input_reg = adapterReadInput;
        adapter.write_output_reg = adapterWriteOutput;
        adapter.read_output_reg = adapterReadOutput;
        adapter.write_direction_reg = adapterWriteDirection;
        adapter.read_direction_reg = adapterReadDirection;
        return &adapter;
    }
}

#endif
