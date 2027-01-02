#pragma once
#include <cstdint>
#include "freertos/FreeRTOS.h"
using esp_websocket_client_handle_t = void *;
using esp_err_t = int;
using esp_event_base_t = const char *;
struct esp_websocket_error_codes_t
{
    int esp_tls_last_esp_err;
    int esp_tls_stack_err;
    int esp_tls_cert_verify_flags;
    int esp_ws_handshake_status_code;
    int esp_transport_sock_errno;
};
struct esp_websocket_event_data_t
{
    uint8_t op_code;
    esp_websocket_error_codes_t error_handle;
};
enum ws_transport_opcodes_t
{
    WS_TRANSPORT_OPCODES_TEXT = 1,
    WS_TRANSPORT_OPCODES_BINARY = 2,
    WS_TRANSPORT_OPCODES_PING = 9,
    WS_TRANSPORT_OPCODES_PONG = 10,
};
int esp_websocket_client_send_with_opcode(esp_websocket_client_handle_t, ws_transport_opcodes_t, const uint8_t *, int, TickType_t);
