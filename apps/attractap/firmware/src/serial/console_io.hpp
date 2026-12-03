#pragma once

// The console port the Serial Configurator talks to: USB-Serial-JTAG on the ESP32-S3 readers, UART0 (GPIO1/3, a
// 3.3 V USB-TTL adapter on the serial pads) on the classic ESP32 BLE bridge. Log output reaches the same port
// through stdout (the ESP-IDF console).

#include <cstdint>
#include <string>

#include "sdkconfig.h"
#if CONFIG_ESP_CONSOLE_UART
#include "driver/uart.h"
#include "driver/uart_vfs.h"
#else
#include <cstdio>
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "console_write.hpp"
#endif

namespace console_io
{
#if !CONFIG_ESP_CONSOLE_UART
    // esp_restart() must not cut off what still waits in the driver's TX ring.
    inline void drain()
    {
        usb_serial_jtag_wait_tx_done(pdMS_TO_TICKS(100));
    }
#endif

    inline void install()
    {
#if CONFIG_ESP_CONSOLE_UART
        // Driver-backed stdout, so log lines and RESP lines from different tasks never interleave mid-byte.
        uart_driver_install(static_cast<uart_port_t>(CONFIG_ESP_CONSOLE_UART_NUM), 512, 1024, 0, nullptr, 0);
        uart_vfs_dev_use_driver(CONFIG_ESP_CONSOLE_UART_NUM);
#else
        usb_serial_jtag_driver_config_t usbConfig = {
            .tx_buffer_size = 1024,
            .rx_buffer_size = 512,
        };
        usb_serial_jtag_driver_install(&usbConfig);
        // stdout through the driver too. Without it log lines go straight to the 64 byte hardware FIFO, which silently
        // drops them while the host is late, and a driver write would overtake or split them.
        usb_serial_jtag_vfs_use_driver();
        esp_register_shutdown_handler(drain);
#endif
    }

#if !CONFIG_ESP_CONSOLE_UART
    // Writes "RESP <topic> <payload>" as one line that arrives whole. printf is not enough on USB-Serial-JTAG: the
    // console gives up on bytes after 50 ms and reports success, so a client loses the reply and waits for its timeout.
    inline void writeReply(const std::string &topic, const std::string &payload)
    {
        // 10 x 100 ms without progress: nobody is reading the port.
        auto send = [](const char *data, size_t size)
        { return usb_serial_jtag_write_bytes(data, size, pdMS_TO_TICKS(100)); };
        auto write = [&](const std::string &part)
        { return writeAll(part.data(), part.size(), send, 10); };
        flockfile(stdout); // no log line may land inside the reply
        fflush(stdout);
        write("RESP " + topic + " ") && write(payload) && write("\r\n");
        funlockfile(stdout);
    }
#endif

    // Non-blocking: one received byte, if any.
    inline bool readByte(uint8_t &byte)
    {
#if CONFIG_ESP_CONSOLE_UART
        return uart_read_bytes(static_cast<uart_port_t>(CONFIG_ESP_CONSOLE_UART_NUM), &byte, 1, 0) == 1;
#else
        return usb_serial_jtag_read_bytes(&byte, 1, 0) == 1;
#endif
    }
}
