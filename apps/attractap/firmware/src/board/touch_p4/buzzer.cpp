#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "board.hpp"

#include "driver/gpio.h"
#include "driver/ledc.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#include "../../logger/logger.hpp"
#include "../../platform.hpp"
#include "logic/buzzer_gate.hpp"

namespace
{
    Logger logger("Buzzer");

    constexpr ledc_channel_t CHANNEL = LEDC_CHANNEL_1;
    constexpr ledc_timer_t TIMER = LEDC_TIMER_1;

    std::function<bool()> nfcFieldOff;
    std::function<void()> nfcFieldBack;
    // The beeper's worker task and the watchdog timer both drive the gate.
    SemaphoreHandle_t lock = nullptr;
    esp_timer_handle_t watchdog = nullptr;

    // Stopping the channel with idle level 0 holds the pin low (rule 1).
    void silence() { ledc_stop(LEDC_LOW_SPEED_MODE, CHANNEL, 0); }

    void tone(bool on)
    {
        if (!on) return silence();
        if (ledc_set_duty(LEDC_LOW_SPEED_MODE, CHANNEL, 1 << 9) != ESP_OK ||
            ledc_update_duty(LEDC_LOW_SPEED_MODE, CHANNEL) != ESP_OK)
            silence();
    }

    TouchP4::BuzzerGate gate({[] { return board::limits().buzzer; },
                              [] { return !nfcFieldOff || nfcFieldOff(); },
                              [] {
                                  if (nfcFieldBack) nfcFieldBack();
                              },
                              tone});

    struct Locked
    {
        Locked() { xSemaphoreTake(lock, portMAX_DELAY); }
        ~Locked() { xSemaphoreGive(lock); }
    };

    // A tone that outlives its time limit or its supply ends here, whatever the worker does.
    void watch(void *)
    {
        if (xSemaphoreTake(lock, 0) != pdTRUE) return;
        gate.tick(millis());
        xSemaphoreGive(lock);
    }

    bool init()
    {
        static bool ready = false;
        if (ready) return true;
        ledc_timer_config_t timer = {};
        timer.speed_mode = LEDC_LOW_SPEED_MODE;
        timer.duty_resolution = LEDC_TIMER_10_BIT;
        timer.timer_num = TIMER;
        timer.freq_hz = BUZZER_PWM_HZ;
        timer.clk_cfg = LEDC_AUTO_CLK;
        ledc_channel_config_t channel = {};
        channel.gpio_num = PIN_BUZZER;
        channel.speed_mode = LEDC_LOW_SPEED_MODE;
        channel.channel = CHANNEL;
        channel.timer_sel = TIMER;
        esp_timer_create_args_t args = {};
        args.callback = watch;
        args.name = "buzzer";
        lock = xSemaphoreCreateMutex();
        if (!lock || ledc_timer_config(&timer) != ESP_OK || ledc_channel_config(&channel) != ESP_OK ||
            (silence(), esp_timer_create(&args, &watchdog) != ESP_OK) ||
            esp_timer_start_periodic(watchdog, 100 * 1000) != ESP_OK)
        {
            logger.error("Buzzer init failed: no beeps");
            gpio_reset_pin(static_cast<gpio_num_t>(PIN_BUZZER));
            gpio_set_direction(static_cast<gpio_num_t>(PIN_BUZZER), GPIO_MODE_OUTPUT);
            gpio_set_level(static_cast<gpio_num_t>(PIN_BUZZER), 0);
            return false;
        }
        ready = true;
        return true;
    }
}

namespace board::buzzer
{
    void setFieldGate(std::function<bool()> fieldOff, std::function<void()> fieldBack)
    {
        nfcFieldOff = std::move(fieldOff);
        nfcFieldBack = std::move(fieldBack);
    }

    bool acquire(uint32_t waitMs)
    {
        if (!init() || !board::limits().buzzer) return false;
        const uint32_t start = millis();
        for (;;)
        {
            {
                Locked locked;
                if (gate.acquire()) return true;
            }
            if (millis() - start >= waitMs) return false;
            delay(20);
        }
    }

    void on()
    {
        if (!lock) return;
        Locked locked;
        gate.on(millis());
    }

    void off()
    {
        if (!lock) return;
        Locked locked;
        gate.off();
    }

    void release()
    {
        if (!lock) return;
        Locked locked;
        gate.release();
    }
}

#endif
