// Run the real embedded OTA state machine with controlled flash and time.
#include "api/ota/ota_updater.hpp"
#include "esp_app_format.h"
#include "freertos/task.h"
#include <functional>
#include <iostream>
#include <stdexcept>
#include <vector>

static void require(bool condition, const char *message)
{
    if (!condition) throw std::runtime_error(message);
}

struct Device
{
    uint32_t now = 10000;
    bool nfcSuspended = false;
    bool failPreparation = false;
    bool failNfcShutdown = false;
    bool hasPartition = true;
    unsigned preparations = 0;
    unsigned reboots = 0;
    unsigned completedImages = 0;
    unsigned bootSelections = 0;
    size_t written = 0;
    bool failWrite = false;
    // Sizes of the writes: a whole erase block at once is what makes them fast.
    std::vector<size_t> writes;
    std::function<void()> onWrite;
} *device;

int64_t esp_timer_get_time() { return int64_t(device->now) * 1000; }
void vTaskDelay(TickType_t ms) { device->now += ms; }
void esp_restart() { ++device->reboots; }
const char *esp_err_to_name(esp_err_t error) { return error == ESP_OK ? "ESP_OK" : "ESP_FAIL"; }
const esp_partition_t *esp_ota_get_next_update_partition(const esp_partition_t *)
{
    static const esp_partition_t partition;
    return device->hasPartition ? &partition : nullptr;
}
esp_err_t esp_ota_begin(const esp_partition_t *, size_t size, esp_ota_handle_t *handle)
{
    require(size == OTA_WITH_SEQUENTIAL_WRITES, "the partition was erased up front, blocking the task watchdog");
    require(device->nfcSuspended, "flash preparation began while NFC was active");
    ++device->preparations;
    if (device->failPreparation) return ESP_FAIL;
    *handle = 1;
    return ESP_OK;
}
esp_err_t esp_ota_write(esp_ota_handle_t, const void *, size_t length)
{
    require(device->nfcSuspended, "NFC restarted before the image was written");
    if (device->onWrite) device->onWrite();
    if (device->failWrite) return ESP_FAIL;
    device->written += length;
    device->writes.push_back(length);
    return ESP_OK;
}
esp_err_t esp_ota_abort(esp_ota_handle_t) { return ESP_OK; }
esp_err_t esp_ota_end(esp_ota_handle_t) { ++device->completedImages; return ESP_OK; }
esp_err_t esp_ota_set_boot_partition(const esp_partition_t *) { ++device->bootSelections; return ESP_OK; }

Logger::Logger(const char *name) : name(name) {}
void Logger::error(const char *) {}
void Logger::errorf(const char *, ...) {}

struct Fixture
{
    Device state;
    Logger logger{"OTA test"};
    unsigned suspensions = 0;
    // Like IReaderTransport::connectionId(): changes when the socket closes and when it opens again.
    uint32_t connection = 1;
    bool sendFails = false;
    unsigned forcedReconnects = 0;
    std::vector<uint32_t> requestedOffsets;
    std::vector<uint32_t> requestedLengths;
    std::vector<int> progress;
    std::string failure;
    std::function<void(int)> onProgress = [&](int value) { progress.push_back(value); };
    std::function<bool(std::string)> onMeta = [&](std::string version) {
        require(version == "next", "wrong firmware version passed to the application");
        state.nfcSuspended = !state.failNfcShutdown;
        ++suspensions;
        return state.nfcSuspended;
    };
    std::function<void(const char *, const char *)> onError = [&](const char *, const char *reason) { failure = reason; };
    OtaUpdater updater{logger, [&](const char *type, JsonObject payload) {
        require(std::string(type) == "FIRMWARE_REQUEST_CHUNK", "unexpected OTA event");
        require(state.nfcSuspended, "chunk requested while NFC was active");
        if (sendFails) return false;
        requestedOffsets.push_back(payload["offset"].as<uint32_t>());
        requestedLengths.push_back(payload["length"].as<uint32_t>());
        return true;
    }, [&](const char *) { ++forcedReconnects; drop(); }, [&]() { return connection; }, onProgress, onMeta, onError};
    JsonDocument metadata;

    Fixture()
    {
        device = &state;
        metadata["version"] = "next";
        metadata["totalSize"] = uint32_t(8192);
    }
    void begin() { updater.begin(metadata.as<JsonObject>()); }
    void drop() { connection += connection % 2; }
    // The socket closed and opened again; the server has not offered the update on it yet.
    void reconnect()
    {
        drop();
        ++connection;
    }
    // The default is the answer of a server before 2.34.0, which never sends more.
    void chunk(size_t length = 4096)
    {
        std::vector<char> image(length);
        image[0] = char(ESP_IMAGE_HEADER_MAGIC);
        updater.onChunk({image.data(), int(image.size()), int(image.size()), 0});
    }
};

static void beforeFlash()
{
    Fixture f;
    f.begin();
    require(f.suspensions == 1 && f.state.preparations == 1, "OTA did not suspend NFC and prepare flash");
    require(f.progress == std::vector<int>{0}, "initial update progress was not published");
    f.updater.tick();
    require(f.requestedOffsets == std::vector<uint32_t>{0}, "first chunk did not start at zero");
}

static void preparationFailure()
{
    Fixture f;
    f.state.failPreparation = true;
    f.begin();
    require(f.failure.find("esp_ota_begin failed") != std::string::npos, "flash failure did not reach the application");
    require(f.updater.inProgress() && f.state.nfcSuspended, "failed preparation left the OTA suspension lifecycle");
    f.updater.tick();
    require(f.state.reboots == 0, "failure rebooted before displaying the error");
    f.state.now += 3001;
    f.updater.tick();
    require(f.state.reboots == 1, "failed flash preparation stranded a suspended reader without rebooting");
    require(f.requestedOffsets.empty(), "failed flash preparation requested firmware data");
}

static void resume()
{
    Fixture f;
    f.begin();
    f.updater.tick();
    f.chunk();
    // Re-authentication after a socket loss re-offers the same image.
    f.reconnect();
    f.begin();
    require(f.state.preparations == 1 && f.suspensions == 1, "resume restarted preparation instead of preserving the update");
    f.updater.tick();
    // 4096 twice: once ahead on the lost connection, then again on the new one.
    require(f.requestedOffsets == std::vector<uint32_t>({0, 4096, 4096}), "reconnected update did not resume at the written offset");
    f.chunk();
    require(f.state.written == 8192 && f.state.completedImages == 1, "resumed image was not completed");
    require(f.state.bootSelections == 1 && f.state.reboots == 1, "completed image was not selected and rebooted");
    require(f.progress.back() == 100 && f.failure.empty(), "resumed update failed to reach 100%");
}

// A request that failed to send was retried every second. Once the reader was connected again a retry went out,
// then the server's new offer requested the same chunk a second time, and both answers were written.
static void oneRequestPerConnection()
{
    Fixture f;
    f.begin();
    f.updater.tick();
    f.sendFails = true;
    f.chunk();
    f.updater.tick();
    f.reconnect();
    f.sendFails = false;
    for (int second = 0; second < 3; ++second)
    {
        f.state.now += 1001;
        f.updater.tick();
    }
    require(f.requestedOffsets == std::vector<uint32_t>{0}, "a chunk was requested before the server offered the update again");
    f.begin();
    f.updater.tick();
    // The same offer again on this connection: the request above is still in flight.
    f.begin();
    f.updater.tick();
    require(f.requestedOffsets == std::vector<uint32_t>({0, 4096}), "one chunk was requested twice on one connection");
    f.chunk();
    require(f.state.written == 8192 && f.state.completedImages == 1 && f.failure.empty(), "resumed image was not completed");
}

// Without a new offer the update must not wait forever: it reconnects, then gives up and reboots.
static void noOfferAfterReconnect()
{
    Fixture f;
    f.begin();
    f.reconnect();
    for (int attempt = 0; attempt < 5; ++attempt)
    {
        // The websocket needs more than 10 s to reconnect: it must not be interrupted by then.
        f.state.now += 30000;
        f.updater.tick();
        require(f.forcedReconnects == unsigned(attempt), "the update dropped a connection that was still coming up");
        f.state.now += 15001;
        f.updater.tick();
        require(f.failure.empty(), "update gave up before its retries were used");
    }
    require(f.forcedReconnects == 5 && f.requestedOffsets.empty(), "waiting for a new offer did not reconnect");
    f.state.now += 45001;
    f.updater.tick();
    require(f.failure == "Firmware chunk request timeout", "update without a new offer was not aborted");
    f.state.now += 3001;
    f.updater.tick();
    require(f.state.reboots == 1, "aborted update did not reboot");
}

// A chunk is a whole flash erase block, and the next one is on its way while it is written.
static void requestAhead()
{
    constexpr uint32_t BLOCK = OtaUpdater::MAX_CHUNK_BYTES;
    Fixture f;
    f.metadata["totalSize"] = uint32_t(2 * BLOCK + 100);
    f.begin();
    f.updater.tick();
    size_t requestsAtWrite = 0;
    f.state.onWrite = [&]() { requestsAtWrite = f.requestedOffsets.size(); };
    f.chunk(BLOCK);
    require(requestsAtWrite == 2, "the next chunk was not requested before the write");
    f.updater.tick();
    require(f.requestedOffsets.size() == 2, "a chunk was requested twice");
    f.chunk(BLOCK);
    f.chunk(100);
    require(f.requestedOffsets == std::vector<uint32_t>({0, BLOCK, 2 * BLOCK}), "wrong chunk offsets");
    require(f.requestedLengths == std::vector<uint32_t>({BLOCK, BLOCK, 100}), "wrong chunk lengths");
    require(f.state.writes == std::vector<size_t>({BLOCK, BLOCK, 100}), "chunks were not written in one piece");
    require(f.state.completedImages == 1 && f.failure.empty(), "image was not completed");
}

// The request that went out ahead failed to send: it is repeated from the offset written by then.
static void requestAheadSendFailure()
{
    constexpr uint32_t BLOCK = OtaUpdater::MAX_CHUNK_BYTES;
    Fixture f;
    f.metadata["totalSize"] = uint32_t(2 * BLOCK);
    f.begin();
    f.updater.tick();
    f.sendFails = true;
    f.chunk(BLOCK);
    f.sendFails = false;
    f.state.now += 1001;
    f.updater.tick();
    f.updater.tick();
    require(f.requestedOffsets == std::vector<uint32_t>({0, BLOCK}), "the failed request was not repeated once");
    require(f.forcedReconnects == 0, "a failed send dropped the connection");
}

// A chunk requested before a write failed still arrives: it must not reach the aborted update.
static void chunkAfterFailure()
{
    constexpr uint32_t BLOCK = OtaUpdater::MAX_CHUNK_BYTES;
    Fixture f;
    f.metadata["totalSize"] = uint32_t(2 * BLOCK);
    f.begin();
    f.updater.tick();
    f.state.failWrite = true;
    f.chunk(BLOCK);
    require(f.failure.find("esp_ota_write failed") != std::string::npos, "write failure did not reach the application");
    f.state.failWrite = false;
    f.chunk(BLOCK);
    require(f.state.written == 0 && f.state.completedImages == 0, "a failed update went on writing");
}

// A link that cannot deliver a full chunk within the timeout gets smaller ones instead of failing for good.
static void slowLink()
{
    Fixture f;
    f.metadata["totalSize"] = uint32_t(2 * OtaUpdater::MAX_CHUNK_BYTES);
    f.begin();
    for (int attempt = 0; attempt < 4; ++attempt)
    {
        f.updater.tick();
        f.state.now += 10001;
        f.updater.tick();
        f.reconnect();
        f.begin();
    }
    require(f.requestedLengths == std::vector<uint32_t>({65536, 16384, 4096, 4096}), "timeouts did not shrink the chunks");
    f.updater.tick();
    f.chunk();
    require(f.requestedOffsets.back() == 4096 && f.failure.empty(), "the update did not go on with small chunks");
}

// A lost connection may say nothing about the link's speed: a run of fast answers brings the large chunks back,
// aligned to the erase blocks again. A slow answer starts the run over.
static void chunksGrowAgain()
{
    constexpr uint32_t BLOCK = OtaUpdater::MAX_CHUNK_BYTES;
    Fixture f;
    f.metadata["totalSize"] = uint32_t(7 * BLOCK);
    f.begin();
    f.updater.tick();
    f.chunk(BLOCK);
    f.reconnect();
    f.begin();
    f.updater.tick();
    require(f.requestedLengths.back() == BLOCK / 4, "the unanswered request did not shrink the chunks");
    // The third answer is slow: 16 fast ones after it end in the middle of a block, the next block starts at 20.
    for (int quarter = 1; quarter <= 20; ++quarter)
    {
        f.state.now += quarter == 3 ? 3000 : 100;
        f.chunk(BLOCK / 4);
        require(f.requestedLengths.back() == (quarter == 20 ? BLOCK : BLOCK / 4), "chunks grew too early or not at all");
    }
    require(f.requestedOffsets.back() == 6 * BLOCK, "the large chunk does not start at an erase block");
    f.chunk(BLOCK);
    require(f.state.completedImages == 1 && f.state.written == 7 * BLOCK, "image was not completed");
}

static void nfcFailure()
{
    Fixture f;
    f.state.failNfcShutdown = true;
    f.begin();
    require(f.failure == "NFC RF shutdown failed", "unconfirmed RF shutdown did not abort the update");
    require(f.state.preparations == 0, "flash was prepared without confirmed RF shutdown");
    f.begin();
    require(f.suspensions == 1, "failed OTA accepted another offer before rebooting");
    f.state.now += 3001;
    f.updater.tick();
    require(f.state.reboots == 1 && f.requestedOffsets.empty(), "RF shutdown failure did not reboot without requesting data");
}

static void invalidOffer()
{
    Fixture f;
    f.metadata["totalSize"] = uint32_t(0);
    f.begin();
    require(!f.updater.inProgress() && f.suspensions == 0, "invalid metadata suspended normal card operation");
    f.metadata["totalSize"] = uint32_t(8192);
    f.state.hasPartition = false;
    f.begin();
    require(!f.updater.inProgress() && f.suspensions == 0, "missing partition suspended normal card operation");
    require(f.state.preparations == 0 && f.requestedOffsets.empty(), "invalid offer started an update");
}

int main(int argc, char **argv)
{
    try
    {
        require(argc == 2, "expected a lifecycle scenario");
        const std::string scenario = argv[1];
        if (scenario == "nfc-before-flash") beforeFlash();
        else if (scenario == "preparation-failure") preparationFailure();
        else if (scenario == "resume") resume();
        else if (scenario == "one-request-per-connection") oneRequestPerConnection();
        else if (scenario == "no-offer-after-reconnect") noOfferAfterReconnect();
        else if (scenario == "request-ahead") requestAhead();
        else if (scenario == "request-ahead-send-failure") requestAheadSendFailure();
        else if (scenario == "chunk-after-failure") chunkAfterFailure();
        else if (scenario == "slow-link") slowLink();
        else if (scenario == "chunks-grow-again") chunksGrowAgain();
        else if (scenario == "nfc-failure") nfcFailure();
        else if (scenario == "invalid-offer") invalidOffer();
        else throw std::runtime_error("unknown lifecycle scenario");
        std::cout << scenario << " passed\n";
    }
    catch (const std::exception &error)
    {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
