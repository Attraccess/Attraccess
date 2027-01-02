#pragma once

// When the Touch P4's buzzer may sound (rules 1, 19 and 21): only with the supply for it, only while the NFC field
// is off, and never longer than MAX_TONE_MS in one go. Hardware-free (tests/touch-p4).

#include <cstdint>
#include <functional>

namespace TouchP4
{
    class BuzzerGate
    {
    public:
        static constexpr uint32_t MAX_TONE_MS = 1000;

        struct Hooks
        {
            std::function<bool()> powerAllows;
            // Switches the NFC field off; false while a card exchange needs it.
            std::function<bool()> fieldOff;
            std::function<void()> fieldBack;
            // Drives the pin: true starts the 2.7 kHz tone, false holds the pin low.
            std::function<void(bool)> tone;
        };

        explicit BuzzerGate(Hooks hooks) : _hooks(std::move(hooks)) {}

        // Before a pattern starts. false: ask again later.
        bool acquire()
        {
            if (!_held) _held = _hooks.fieldOff();
            return _held;
        }

        void on(uint32_t nowMs)
        {
            if (!_held || !_hooks.powerAllows())
            {
                off();
                return;
            }
            _sounding = true;
            _since = nowMs;
            _hooks.tone(true);
        }

        void off()
        {
            _sounding = false;
            _hooks.tone(false);
        }

        // Called regularly: ends a tone that ran too long or lost its supply.
        void tick(uint32_t nowMs)
        {
            if (_sounding && (nowMs - _since >= MAX_TONE_MS || !_hooks.powerAllows())) off();
        }

        // After the pattern: the pin low, then the field back.
        void release()
        {
            off();
            if (_held) _hooks.fieldBack();
            _held = false;
        }

        bool sounding() const { return _sounding; }
        bool held() const { return _held; }

    private:
        Hooks _hooks;
        bool _held = false;
        bool _sounding = false;
        uint32_t _since = 0;
    };
}
