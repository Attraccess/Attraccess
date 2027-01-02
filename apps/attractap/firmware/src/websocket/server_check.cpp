#include "server_check.hpp"

#include <cstring>
#include <memory>
#include <string>
#include <sys/socket.h>

#include "esp_tls.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "sdkconfig.h"

#include "../logger/logger.hpp"
#include "../platform.hpp"

using connection_help::Answer;
using connection_help::Check;

namespace
{
    Logger logger("ServerCheck");

    constexpr int TIMEOUT_MS = 6000;
    // Headers of a server behind a proxy take about 2 KB; the JSON with the name follows them.
    constexpr size_t MAX_RESPONSE = 6144;
    // A TLS handshake needs more stack than the bridge's connect task has. The WebSocket task, which had as much,
    // has ended by now.
    constexpr uint32_t STACK = 8192;
#if CONFIG_SPIRAM
    constexpr uint32_t STACK_CAPS = MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT;
#else
    constexpr uint32_t STACK_CAPS = MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT;
#endif

    struct Job
    {
        Check check;
        AttraccessApiConfig config;
        const char *caPem;
        Answer answer;
        SemaphoreHandle_t done;
    };

    struct TlsDelete
    {
        void operator()(esp_tls_t *tls) const { esp_tls_conn_destroy(tls); }
    };
    using Connection = std::unique_ptr<esp_tls_t, TlsDelete>;

    Connection open(const AttraccessApiConfig &config, const char *caPem)
    {
        Connection connection(esp_tls_init());
        if (!connection) return nullptr;
        esp_tls_cfg_t cfg = {};
        cfg.timeout_ms = TIMEOUT_MS;
        cfg.is_plain_tcp = caPem == nullptr;
        if (caPem)
        {
            cfg.cacert_buf = reinterpret_cast<const unsigned char *>(caPem);
            cfg.cacert_bytes = strlen(caPem) + 1;
        }
        const int opened = esp_tls_conn_new_sync(config.hostname.c_str(), static_cast<int>(config.hostname.size()),
                                                 config.port, &cfg, connection.get());
        if (opened != 1) return nullptr;
        int socket = -1;
        if (esp_tls_get_conn_sockfd(connection.get(), &socket) == ESP_OK)
        {
            timeval timeout = {};
            timeout.tv_sec = TIMEOUT_MS / 1000;
            setsockopt(socket, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
            setsockopt(socket, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));
        }
        return connection;
    }

    bool send(esp_tls_t *connection, const void *data, size_t length)
    {
        return esp_tls_conn_write(connection, data, length) == static_cast<ssize_t>(length);
    }

    Answer serverInfo(const AttraccessApiConfig &config, const char *caPem)
    {
        Connection connection = open(config, caPem);
        if (!connection) return {};
        const std::string request = "GET /api/info HTTP/1.1\r\nHost: " + config.hostname + ":" + std::to_string(config.port) +
                                    "\r\nUser-Agent: Attractap\r\nAccept: application/json\r\nConnection: close\r\n\r\n";
        if (!send(connection.get(), request.data(), request.size())) return {};
        std::string response;
        Answer answer;
        char buffer[512];
        const uint32_t startedMs = millis();
        while (response.size() < MAX_RESPONSE && millis() - startedMs < TIMEOUT_MS)
        {
            const ssize_t read = esp_tls_conn_read(connection.get(), buffer, sizeof(buffer));
            if (read <= 0) break;
            response.append(buffer, static_cast<size_t>(read));
            answer = connection_help::readHttpAnswer(response);
            if (answer.attraccess || (answer.httpStatus != 0 && answer.httpStatus != 200 && response.find("\r\n\r\n") != std::string::npos))
                break;
        }
        return answer;
    }

    bool speaksTls(const AttraccessApiConfig &config)
    {
        Connection connection = open(config, nullptr);
        uint8_t answer[8];
        if (!connection || !send(connection.get(), connection_help::TLS_GREETING, sizeof(connection_help::TLS_GREETING))) return false;
        const ssize_t read = esp_tls_conn_read(connection.get(), answer, sizeof(answer));
        return read > 0 && connection_help::isTlsAnswer(answer, static_cast<size_t>(read));
    }

    Answer perform(const Job &job)
    {
        if (job.check == Check::PlainHttp) return serverInfo(job.config, nullptr);
        Answer answer = serverInfo(job.config, job.config.useSSL ? job.caPem : nullptr);
        // Most TLS servers answer a plain request with 400 or hang up.
        if (!job.config.useSSL && (answer.httpStatus == 0 || answer.httpStatus == 400)) answer.speaksTls = speaksTls(job.config);
        return answer;
    }

    void taskEntry(void *argument)
    {
        Job &job = *static_cast<Job *>(argument);
        job.answer = perform(job);
        xSemaphoreGive(job.done);
        vTaskSuspend(nullptr); // deleted by run(): a task cannot free its own PSRAM stack
    }
}

Answer ServerCheck::run(Check check, const AttraccessApiConfig &config, const char *caPem)
{
    if (check == Check::None) return {};
    Job job{check, config, caPem, {}, xSemaphoreCreateBinary()};
    if (!job.done) return {};
    TaskHandle_t task = nullptr;
    const auto start = [&]() {
        return xTaskCreatePinnedToCoreWithCaps(taskEntry, "ws_check", STACK, &job, 2, &task, tskNO_AFFINITY, STACK_CAPS) == pdPASS;
    };
    bool started = start();
    if (!started)
    {
        // The idle task frees the stack of the WebSocket task, which may not have happened yet.
        delay(100);
        started = start();
    }
    if (!started)
    {
        logger.error("Not enough memory to check the server: the cause may be imprecise");
    }
    else
    {
        xSemaphoreTake(job.done, portMAX_DELAY);
        vTaskDeleteWithCaps(task);
    }
    vSemaphoreDelete(job.done);
    return job.answer;
}
