#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "board.hpp"

#include <atomic>

#include "driver/gpio.h"
#include "driver/ledc.h"
#include "driver/temperature_sensor.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#include "../../logger/logger.hpp"
#include "../../platform.hpp"
#include "expander.hpp"

namespace
{
    Logger logger("Board");

    constexpr ledc_channel_t BACKLIGHT_CHANNEL = LEDC_CHANNEL_0;
    constexpr ledc_timer_t BACKLIGHT_TIMER = LEDC_TIMER_0;
    constexpr uint32_t BACKLIGHT_HZ = 30000;
    constexpr uint32_t BACKLIGHT_MAX = (1u << 10) - 1;

    portMUX_TYPE stateLock = portMUX_INITIALIZER_UNLOCKED;
    TouchP4::PowerSource power;
    TouchP4::Thermal thermal;
    std::atomic<bool> backlightOn{false};
    std::atomic<bool> phyIsMissing{false};
    std::atomic<bool> phyIsFound{false};
    std::atomic<int> temperatureDeciC{INT16_MIN};
    temperature_sensor_handle_t temperatureSensor = nullptr;

    void inputPullDown(int pin)
    {
        gpio_config_t cfg = {};
        cfg.pin_bit_mask = 1ULL << pin;
        cfg.mode = GPIO_MODE_INPUT;
        cfg.pull_down_en = GPIO_PULLDOWN_ENABLE;
        gpio_config(&cfg);
    }

    void outputLevel(int pin, int level)
    {
        gpio_reset_pin(static_cast<gpio_num_t>(pin));
        gpio_set_level(static_cast<gpio_num_t>(pin), level);
        gpio_set_direction(static_cast<gpio_num_t>(pin), GPIO_MODE_OUTPUT);
    }

    void initBacklight()
    {
        ledc_timer_config_t timer = {};
        timer.speed_mode = LEDC_LOW_SPEED_MODE;
        timer.duty_resolution = LEDC_TIMER_10_BIT;
        timer.timer_num = BACKLIGHT_TIMER;
        timer.freq_hz = BACKLIGHT_HZ;
        timer.clk_cfg = LEDC_AUTO_CLK;
        ledc_channel_config_t channel = {};
        channel.gpio_num = PIN_BACKLIGHT;
        channel.speed_mode = LEDC_LOW_SPEED_MODE;
        channel.channel = BACKLIGHT_CHANNEL;
        channel.timer_sel = BACKLIGHT_TIMER;
        channel.duty = 0;
        if (ledc_timer_config(&timer) != ESP_OK || ledc_channel_config(&channel) != ESP_OK)
            logger.error("Backlight PWM init failed");
    }

    void applyBacklight()
    {
        const uint32_t duty = backlightOn ? BACKLIGHT_MAX * board::limits().backlightPercent / 100 : 0;
        ledc_set_duty(LEDC_LOW_SPEED_MODE, BACKLIGHT_CHANNEL, duty);
        ledc_update_duty(LEDC_LOW_SPEED_MODE, BACKLIGHT_CHANNEL);
    }

    void pollPower()
    {
        uint8_t inputs = 0;
        const bool ok = board::expander::readInputs(inputs);
        portENTER_CRITICAL(&stateLock);
        const bool wasUsbOnly = power.usbOnly();
        power.update(ok, inputs & (1u << board::EXP_DC_PRESENT), inputs & (1u << board::EXP_POE_PRESENT));
        const bool usbOnly = power.usbOnly();
        portEXIT_CRITICAL(&stateLock);
        if (usbOnly != wasUsbOnly)
            logger.infof("Supply: %s", usbOnly ? "USB only or unknown, limits on" : "DC or PoE, limits off");
    }

    void pollTemperature()
    {
        float celsius = 0;
        if (!temperatureSensor || temperature_sensor_get_celsius(temperatureSensor, &celsius) != ESP_OK) return;
        temperatureDeciC = static_cast<int>(celsius * 10);
        portENTER_CRITICAL(&stateLock);
        const auto before = thermal.level();
        const auto level = thermal.update(celsius);
        portEXIT_CRITICAL(&stateLock);
        if (level != before)
            logger.errorf("Chip at %d C: heat level %u", static_cast<int>(celsius), static_cast<unsigned>(level));
    }

    void powerTask(void *)
    {
        uint32_t ticks = 0;
        for (;;)
        {
            pollPower();
            if (ticks++ % 4 == 0) pollTemperature();
            applyBacklight();
            vTaskDelay(pdMS_TO_TICKS(TouchP4::PowerSource::POLL_MS));
        }
    }
}

namespace board
{
    void earlyInit()
    {
        outputLevel(PIN_BUZZER, 0);
        outputLevel(PIN_WS2812_DATA, 0);
        outputLevel(PIN_BACKLIGHT, 0);
        // Rule 27. GPIO28 to 33 follow when the PHY does not answer; GPIO34 to 36 keep the board's pull-ups and
        // GPIO39 to 45 go to the ESP32-C5 on every assembly.
        for (int pin : {27, 48, 53, 54}) inputPullDown(pin);
        outputLevel(PIN_NFC_RST, 1);
        initBacklight();
        temperature_sensor_config_t config = TEMPERATURE_SENSOR_CONFIG_DEFAULT(20, 100);
        if (temperature_sensor_install(&config, &temperatureSensor) != ESP_OK ||
            temperature_sensor_enable(temperatureSensor) != ESP_OK)
        {
            logger.error("Chip temperature sensor unavailable");
            temperatureSensor = nullptr;
        }
    }

    void start()
    {
        expander::begin();
        pollPower();
        pollTemperature();
        if (xTaskCreate(powerTask, "BoardPower", 3072, nullptr, 2, nullptr) != pdPASS)
            logger.error("Power task not started: USB limits stay on");
    }

    PowerSource powerSource()
    {
        portENTER_CRITICAL(&stateLock);
        const PowerSource copy = power;
        portEXIT_CRITICAL(&stateLock);
        return copy;
    }

    Limits limits()
    {
        portENTER_CRITICAL(&stateLock);
        const Limits current = TouchP4::limitsFor(power, thermal.level());
        portEXIT_CRITICAL(&stateLock);
        return current;
    }

    bool chipTemperature(float &celsius)
    {
        const int value = temperatureDeciC;
        celsius = value / 10.0f;
        return value != INT16_MIN;
    }

    void setBacklight(bool on)
    {
        backlightOn = on;
        applyBacklight();
    }

    void resetNfc()
    {
        gpio_set_level(static_cast<gpio_num_t>(PIN_NFC_RST), 0);
        delay(10);
        gpio_set_level(static_cast<gpio_num_t>(PIN_NFC_RST), 1);
        delay(10);
    }

    void markPhyMissing()
    {
        phyIsMissing = true;
        for (int pin = PIN_ETH_CRS_DV; pin <= PIN_ETH_TX_EN; pin++) inputPullDown(pin);
    }
    bool phyMissing() { return phyIsMissing; }
    void markPhyFound() { phyIsFound = true; }
    bool phyFound() { return phyIsFound; }
}

#endif
