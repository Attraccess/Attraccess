// Host test: the Bluetooth setup shared by the BLE bridge and the readers (src/bt_setup/bt_setup_logic.hpp): the
// setup window, the readers' triggers, the advertised name, line assembly, chunking and the link guard; and the Lite
// ring while the window is open (src/led/led_bt_setup.hpp). Also what the ring blinks when something is wrong
// (src/led/led_problem.hpp) and when a card reader module counts as missing (src/rfid/reader_module.hpp).
#include "bt_setup_logic.hpp"
#include "led_bt_setup.hpp"
#include "led_problem.hpp"
#include "reader_module.hpp"

#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

static int failures = 0;
#define CHECK(cond)                                                              \
    do {                                                                         \
        if (!(cond)) { std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); failures++; } \
    } while (0)

using namespace bt_setup;

static constexpr Device FRESH{};
static constexpr Device PAIRED_BOOT{true, false, false, true};

static void setupWindow()
{
    using C = SetupWindow::Change;
    // A paired device never opens it by itself.
    SetupWindow w;
    CHECK(w.request(PAIRED_BOOT, 1000) == C::None && !w.isOpen());
    CHECK(w.update(false, 2000) == C::None);

    // Unpaired: opens, a second request changes nothing, closes after 10 minutes.
    CHECK(w.request(FRESH, 1000) == C::Open && w.isOpen());
    CHECK(w.request(FRESH, 5000) == C::None);
    CHECK(w.update(false, 1000 + SetupWindow::OPEN_MS - 1) == C::None && w.isOpen());
    CHECK(w.update(false, 1000 + SetupWindow::OPEN_MS) == C::Close && !w.isOpen());
    CHECK(w.update(false, 1000 + SetupWindow::OPEN_MS + 1) == C::None);
    // It does not reopen by itself, only with a new request.
    CHECK(!w.isOpen());

    // Setup done: closes a short time after the reader got paired (the web app reads the status first).
    CHECK(w.request(FRESH, 50000) == C::Open);
    CHECK(w.update(true, 60000) == C::None);
    CHECK(w.update(false, 60000 + SetupWindow::CLOSE_AFTER_PAIRED_MS - 1) == C::None);
    CHECK(w.update(false, 60000 + SetupWindow::CLOSE_AFTER_PAIRED_MS) == C::Close);
    // A new window after a close starts fresh: an old pairing moment does not close it at once.
    CHECK(w.request(FRESH, 200000) == C::Open);
    CHECK(w.update(false, 200001) == C::None && w.isOpen());

    // millis() wrap.
    SetupWindow wrap;
    CHECK(wrap.request(FRESH, 0xFFFFFF00u) == C::Open);
    CHECK(wrap.update(false, SetupWindow::OPEN_MS - 0x101) == C::None);
    CHECK(wrap.update(false, SetupWindow::OPEN_MS - 0x100) == C::Close);
}

// Help for a paired device that lost its server (ATT-2064).
static void helpForPairedDevice()
{
    using C = SetupWindow::Change;
    const Device asked{true, true, false, true};
    SetupWindow w;
    CHECK(w.request(asked, 1000) == C::Open && w.isOpen());
    CHECK(w.update(false, 1000 + SetupWindow::OPEN_MS) == C::Close);
    // Not while it has a session, and not without a PIN to protect it.
    CHECK(!mayOpen({true, true, true, true}));
    CHECK(!mayOpen({true, true, false, false}));
    // Opening it gives new guesses at the PIN only on a device that is not paired, and only to someone at it.
    CHECK(openingForgetsWrongPins(true, false));
    CHECK(!openingForgetsWrongPins(true, true));
    CHECK(!openingForgetsWrongPins(false, false));
    // It closes shortly after the device is back with its server.
    CHECK(w.request(asked, 2000000) == C::Open);
    CHECK(w.update(true, 2001000) == C::None);
    CHECK(w.update(true, 2001000 + SetupWindow::CLOSE_AFTER_PAIRED_MS) == C::Close);

    for (const char *allowed : {"auth.status.get", "network.status.get", "network.wifi.ssids.get", "network.wifi.credentials.set",
                                "api.status.get", "api.configuration.set"})
        CHECK(helpCommandAllowed(allowed));
    for (const char *refused : {"auth.code.set", "api.certificate.reset", "device.restart", "ui.screenshot.get", "", "api.status.get2"})
        CHECK(!helpCommandAllowed(refused));
}

static void ledProblem()
{
    using LedProblem::Light;
    // Counts the lit phases of one round, sampled like the LED task does.
    const auto count = [](uint8_t blinks, bool setupOpen, Light wanted) {
        int seen = 0;
        Light before = Light::Off;
        for (uint32_t t = 0; t < LedProblem::roundMs(blinks, setupOpen); t += 50)
        {
            const Light now = LedProblem::light(t, blinks, setupOpen);
            if (now == wanted && before != wanted) ++seen;
            before = now;
        }
        return seen;
    };
    for (uint8_t blinks = 1; blinks <= 5; ++blinks)
    {
        CHECK(count(blinks, false, Light::Red) == blinks);
        CHECK(count(blinks, false, Light::Blue) == 0);
        CHECK(count(blinks, true, Light::Red) == blinks);
        CHECK(count(blinks, true, Light::Blue) == 2);
        // It starts with red and repeats.
        CHECK(LedProblem::light(0, blinks, true) == Light::Red);
        CHECK(LedProblem::light(LedProblem::roundMs(blinks, true), blinks, true) == Light::Red);
    }
}

static void readerModule()
{
    using ReaderModule::Next;
    ReaderModule::Check check;
    CHECK(check.onTry(true, false) == Next::Working && check.answers());
    // One missed answer is no missing module.
    CHECK(check.onTry(false, false) == Next::TrySoon && !check.answers());
    CHECK(check.onTry(true, false) == Next::Working && check.answers());
    // Three in a row restart the reader, once.
    CHECK(check.onTry(false, false) == Next::TrySoon);
    CHECK(check.onTry(false, false) == Next::TrySoon);
    CHECK(check.onTry(false, false) == Next::Restart);
    ReaderModule::Check after;
    CHECK(after.onTry(false, true) == Next::TrySoon);
    CHECK(after.onTry(false, true) == Next::TrySoon);
    CHECK(after.onTry(false, true) == Next::Missing);
    CHECK(after.onTry(false, true) == Next::Missing && !after.answers());
    // Plugged in again: back to work without a restart.
    CHECK(after.onTry(true, true) == Next::Working && after.answers());

    // Soon while it is not clear yet, then seldom; more seldom when a look stops the screen for seconds.
    CHECK(check.interval(false, 2700) == ReaderModule::RETRY_MS);
    CHECK(after.interval(false, 5) == ReaderModule::CHECK_MS);
    CHECK(after.interval(true, 100) == ReaderModule::CHECK_MS);
    CHECK(after.interval(true, 2700) == ReaderModule::CHECK_SLOW_BUS_MS);
}

static void lineAssembly()
{
    std::vector<std::string> lines;
    auto collect = [&](const std::string &line) { lines.push_back(line); };
    LineAssembler a(24);
    auto feed = [&](const std::string &bytes) { a.feed(reinterpret_cast<const uint8_t *>(bytes.data()), bytes.size(), collect); };

    // A line split over several writes, \r\n endings, empty lines ignored.
    feed("CMND auth.");
    feed("status.get\r");
    CHECK(lines.empty());
    feed("\n\nCMND a\nCMND b");
    CHECK(lines.size() == 2 && lines[0] == "CMND auth.status.get" && lines[1] == "CMND a");
    feed("\n");
    CHECK(lines.size() == 3 && lines[2] == "CMND b");

    // Too long: dropped whole, the next line is intact.
    lines.clear();
    feed(std::string(25, 'x'));
    feed("yyyy\nCMND ok\n");
    CHECK(lines.size() == 1 && lines[0] == "CMND ok");
    // Exactly the limit is fine.
    lines.clear();
    feed(std::string(24, 'z') + "\n");
    CHECK(lines.size() == 1 && lines[0].size() == 24);
    // reset() forgets a partial line (the web app disconnected mid-command).
    lines.clear();
    feed("CMND half");
    a.reset();
    feed("CMND new\n");
    CHECK(lines.size() == 1 && lines[0] == "CMND new");
}

static void chunking()
{
    std::vector<std::pair<size_t, size_t>> parts;
    auto record = [&](size_t offset, size_t size) {
        parts.emplace_back(offset, size);
        return true;
    };
    CHECK(forEachChunk(10, 4, record));
    using Part = std::pair<size_t, size_t>;
    const std::vector<Part> expected{{0, 4}, {4, 4}, {8, 2}};
    CHECK(parts == expected);
    parts.clear();
    CHECK(forEachChunk(8, 4, record) && parts.size() == 2);
    parts.clear();
    CHECK(forEachChunk(0, 4, record) && parts.empty());
    CHECK(!forEachChunk(4, 0, record));
    // A failed send stops the rest.
    int calls = 0;
    CHECK(!forEachChunk(10, 2, [&](size_t, size_t) { return ++calls < 2; }));
    CHECK(calls == 2);
}

static void remaining()
{
    SetupWindow w;
    CHECK(w.remainingMs(1000) == 0);
    w.request(FRESH, 1000);
    CHECK(w.remainingMs(1000) == SetupWindow::OPEN_MS);
    CHECK(w.remainingMs(1000 + SetupWindow::OPEN_MS - 1) == 1);
    CHECK(w.remainingMs(1000 + SetupWindow::OPEN_MS) == 0);
    // Across the millis() wrap.
    SetupWindow wrap;
    wrap.request(FRESH, 0xFFFFFFF0u);
    CHECK(wrap.remainingMs(0x10) == SetupWindow::OPEN_MS - 0x20);

    CHECK(countdown(SetupWindow::OPEN_MS) == "10:00");
    CHECK(countdown(599001) == "10:00");
    CHECK(countdown(599000) == "09:59");
    CHECK(countdown(61000) == "01:01");
    CHECK(countdown(1) == "00:01");
    CHECK(countdown(0) == "00:00");
}

// A reader opens the window at boot (a request with its pairing state) and on the Touch's button.
static void readerTriggers()
{
    using C = SetupWindow::Change;
    // At boot: only an unpaired reader opens it.
    SetupWindow paired;
    CHECK(paired.request(PAIRED_BOOT, 0) == C::None && !paired.isOpen());
    SetupWindow fresh;
    CHECK(fresh.request(FRESH, 0) == C::Open && fresh.isOpen());

    // The button: only on an unpaired reader, only while no window is open.
    CHECK(buttonVisible(false, false));
    CHECK(!buttonVisible(false, true));
    CHECK(!buttonVisible(true, false));
    CHECK(!buttonVisible(true, true));
    // After the boot window timed out, the button opens a new one with a full 10 minutes.
    CHECK(fresh.update(false, SetupWindow::OPEN_MS) == C::Close);
    CHECK(buttonVisible(false, fresh.isOpen()));
    CHECK(fresh.request(FRESH, SetupWindow::OPEN_MS + 5000) == C::Open);
    CHECK(fresh.remainingMs(SetupWindow::OPEN_MS + 5000) == SetupWindow::OPEN_MS);
    CHECK(!buttonVisible(false, fresh.isOpen()));
}

static void names()
{
    const uint8_t mac[6] = {0xDC, 0xB4, 0xD9, 0x21, 0x71, 0xC8};
    char name[MAX_NAME_LENGTH + 1];
    formatName(name, sizeof name, "Attractap Touch", mac);
    CHECK(std::string(name) == "Attractap Touch 71C8");
    formatName(name, sizeof name, "Attractap Lite", mac);
    CHECK(std::string(name) == "Attractap Lite 71C8");
    formatName(name, sizeof name, "Attractap Bridge", mac);
    CHECK(std::string(name) == "Attractap Bridge 71C8");
    // A prefix too long for the scan response is cut; the MAC part always stays.
    formatName(name, sizeof name, "Attractap Something Much Too Long", mac);
    CHECK(std::strlen(name) == MAX_NAME_LENGTH);
    CHECK(std::string(name).substr(MAX_NAME_LENGTH - NAME_SUFFIX_LENGTH) == " 71C8");
}

// Wrong PINs over Bluetooth: 5, then nothing until reset (a power cycle or a window opened at the device).
static void pinGuard()
{
    PinGuard guard;
    for (int i = 0; i < PinGuard::MAX_WRONG; i++)
    {
        CHECK(guard.allowed());
        guard.rejected();
    }
    CHECK(!guard.allowed());
    for (int i = 0; i < 300; i++) guard.rejected(); // no wrap back to "allowed"
    CHECK(!guard.allowed());
    guard.reset();
    CHECK(guard.allowed());

    // Restored after a restart: the count carries over, garbage clamps to "refused".
    CHECK(PinGuard(PinGuard::MAX_WRONG - 1).allowed());
    CHECK(PinGuard(PinGuard::MAX_WRONG - 1).count() == PinGuard::MAX_WRONG - 1);
    CHECK(!PinGuard(PinGuard::MAX_WRONG).allowed());
    CHECK(!PinGuard(0xDEADBEEFu).allowed());
}

// The 10 s close after an authenticated session also across the millis() wrap.
static void closeAfterPairedAcrossWrap()
{
    SetupWindow w;
    CHECK(w.request(FRESH, 0xFFFFF000u) == SetupWindow::Change::Open);
    CHECK(w.update(true, 0xFFFFFFF0u) == SetupWindow::Change::None);
    CHECK(w.update(true, 0xFFFFFFF0u + SetupWindow::CLOSE_AFTER_PAIRED_MS - 1) == SetupWindow::Change::None);
    CHECK(w.update(true, 0xFFFFFFF0u + SetupWindow::CLOSE_AFTER_PAIRED_MS) == SetupWindow::Change::Close);
}

// The Lite ring: the pairing pattern above the Bluetooth setup above "Configuration Required" and "Initializing".
static void liteRing()
{
    using B = LedBtSetup::Base;
    CHECK(LedBtSetup::shows(B::ConfigRequired, true));
    CHECK(LedBtSetup::shows(B::Init, true));
    CHECK(!LedBtSetup::shows(B::PairingPending, true));
    CHECK(!LedBtSetup::shows(B::Other, true));
    for (B base : {B::ConfigRequired, B::Init, B::PairingPending, B::Other}) CHECK(!LedBtSetup::shows(base, false));

    // Waiting for the browser: two short blue pulses every period over a dim ring. Linked: steady.
    std::string pattern;
    for (uint32_t t = 0; t < LedBtSetup::PERIOD_MS; t += 50) pattern += LedBtSetup::level(t, false) == 255 ? '1' : '0';
    CHECK(pattern == "111" + std::string(2, '0') + "111" + std::string(22, '0'));
    CHECK(LedBtSetup::level(LedBtSetup::PERIOD_MS - 1, false) == LedBtSetup::DIM_LEVEL);
    CHECK(LedBtSetup::DIM_LEVEL > 0);
    for (uint32_t t = 0; t < LedBtSetup::PERIOD_MS; t += 50) CHECK(LedBtSetup::level(t, true) == 255);
}

static void linkGuard()
{
    LinkGuard g;
    CHECK(!g.shouldDrop(0));
    // Not encrypted within 30 s: dropped.
    g.connected(1000);
    CHECK(!g.shouldDrop(1000 + LinkGuard::UNENCRYPTED_MS - 1));
    CHECK(g.shouldDrop(1000 + LinkGuard::UNENCRYPTED_MS));
    // Encrypted: the idle limit applies, every command restarts it.
    g.connected(100000);
    g.encryptedNow();
    CHECK(!g.shouldDrop(100000 + LinkGuard::UNENCRYPTED_MS));
    g.command(200000);
    CHECK(!g.shouldDrop(200000 + LinkGuard::IDLE_MS - 1));
    CHECK(g.shouldDrop(200000 + LinkGuard::IDLE_MS));
    g.disconnected();
    CHECK(!g.shouldDrop(200000 + LinkGuard::IDLE_MS));
    // millis() wrap.
    g.connected(0xFFFFFF00u);
    CHECK(!g.shouldDrop(0x10));
    // A command stamped just after the caller read the clock: not 49 days of quiet.
    g.command(5000);
    CHECK(!g.shouldDrop(4990));
    // Asked once per link: while the drop is under way it is not asked again, a new link is.
    g.connected(0);
    CHECK(g.shouldDrop(LinkGuard::UNENCRYPTED_MS));
    g.dropping();
    CHECK(!g.shouldDrop(LinkGuard::UNENCRYPTED_MS + 1));
    g.connected(100);
    CHECK(g.shouldDrop(100 + LinkGuard::UNENCRYPTED_MS));
}

int main()
{
    setupWindow();
    helpForPairedDevice();
    ledProblem();
    readerModule();
    remaining();
    readerTriggers();
    names();
    lineAssembly();
    chunking();
    liteRing();
    pinGuard();
    linkGuard();
    closeAfterPairedAcrossWrap();
    if (failures) return 1;
    std::puts("bt setup logic ok");
    return 0;
}
