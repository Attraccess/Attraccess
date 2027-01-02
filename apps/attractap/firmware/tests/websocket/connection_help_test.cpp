#include "connection_help/attempt.hpp"
#include "connection_help/problem_policy.hpp"

#include <iostream>
#include <set>
#include <stdexcept>

using namespace connection_help;

static void require(bool condition, const std::string &message)
{
    if (!condition) throw std::runtime_error(message);
}

static Verdict verdict(const Attempt &attempt, const Answer &answer = {})
{
    Check check;
    firstLook(attempt, check);
    return conclude(attempt, check, answer);
}

static void expect(const char *what, const Verdict &actual, Cause cause, bool networkWorks, bool certificateError = false)
{
    require(actual.cause == cause, std::string(what) + ": got " + code(actual.cause));
    require(actual.networkWorks == networkWorks, std::string(what) + ": wrong about the network");
    require(actual.certificateError == certificateError, std::string(what) + ": wrong about the certificate search");
}

static void attempts()
{
    const Answer attraccess{.httpStatus = 200, .attraccess = true};
    expect("unknown name", verdict({.useSSL = true, .transportError = 0x8001}), Cause::Address, false);
    expect("refused", verdict({.transportError = 0x8004, .socketError = 111}), Cause::Unreachable, false);
    expect("timeout", verdict({.useSSL = true, .transportError = 0x8006}), Cause::Unreachable, false);

    // A plain nginx forwards the request without the upgrade: Attraccess itself answers 404 (or 400, 426).
    for (const int status : {400, 404, 426})
        for (const bool ssl : {false, true})
            expect("proxy without upgrade", verdict({.useSSL = ssl, .httpStatus = status}, attraccess), Cause::ProxyWebsocket, true);
    expect("long header, status unknown", verdict({.useSSL = true}, attraccess), Cause::ProxyWebsocket, true);
    expect("another web server", verdict({.httpStatus = 404}, {.httpStatus = 404}), Cause::Address, true);
    expect("another web server, 200", verdict({.httpStatus = 200}, {.httpStatus = 200}), Cause::Address, true);

    for (const int status : {502, 503, 504, 521})
        expect("server down", verdict({.useSSL = true, .httpStatus = status}), Cause::ServerDown, true);
    expect("server down in the check", verdict({.httpStatus = 404}, {.httpStatus = 502}), Cause::ServerDown, true);

    expect("TLS to a plain port", verdict({.useSSL = true, .transportError = 0x801A, .tlsError = 0x7200}, {.httpStatus = 400}),
           Cause::SslMismatch, true);
    expect("TLS to a plain port that keeps waiting", verdict({.useSSL = true, .transportError = 0x8006}, {.httpStatus = 200}),
           Cause::SslMismatch, true);
    expect("TLS handshake breaks off", verdict({.useSSL = true, .transportError = 0x801A, .tlsError = 0x7280}), Cause::Unreachable, false);
    expect("TLS server does not know the name", verdict({.useSSL = true, .transportError = 0x801A, .tlsError = 0x7780}), Cause::Address, true);
    expect("plain to a TLS port", verdict({.httpStatus = 400}, {.httpStatus = 400, .speaksTls = true}), Cause::SslMismatch, true);
    expect("plain to a silent TLS port", verdict({}, {.speaksTls = true}), Cause::SslMismatch, true);
    expect("redirect to https", verdict({.opened = true}, {.httpStatus = 301, .redirectsToHttps = true}), Cause::SslMismatch, true);
    expect("redirect elsewhere", verdict({.useSSL = true, .opened = true}, {.httpStatus = 302, .redirectsToHttps = true}), Cause::Address, true);

    expect("unknown authority", verdict({.useSSL = true, .transportError = 0x801A, .tlsError = 0x2700, .certificateFlags = 0x08}),
           Cause::Certificate, true, true);
    // What ESP-IDF reports on a real reader: the error, but no reason.
    expect("certificate without a reason", verdict({.useSSL = true, .transportError = 0x801A, .tlsError = 0x2700}), Cause::Certificate, true, true);
    require(!verdict({.useSSL = true, .transportError = 0x801A, .tlsError = 0x2700, .certificateFlags = 0x08}).wrongName, "no name mismatch");
    require(verdict({.useSSL = true, .transportError = 0x801A, .tlsError = 0x2700, .certificateFlags = 0x0c}).wrongName, "name mismatch missed");

    expect("opens, protocol lost", verdict({.useSSL = true, .opened = true, .transportError = 0x8008}, attraccess), Cause::SessionFailed, true);
    expect("nothing but silence", verdict({}), Cause::Unreachable, false);
}

static void answers()
{
    const auto info = readHttpAnswer("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{\"name\":\"Attraccess API\",\"version\":\"2\"}");
    require(info.httpStatus == 200 && info.attraccess, "Attraccess was not recognised");
    require(!readHttpAnswer("HTTP/1.1 404 Not Found\r\n\r\n{\"name\":\"Attraccess API\"}").attraccess, "a 404 is not the server info");
    require(!readHttpAnswer("HTTP/1.1 200 OK\r\nX-Name: \"Attraccess API\"\r\n").attraccess, "a header is not the body");
    const auto redirect = readHttpAnswer("HTTP/1.1 308 Permanent Redirect\r\nServer: x\r\nLOCATION:  HTTPS://a.example/\r\n\r\n");
    require(redirect.httpStatus == 308 && redirect.redirectsToHttps, "redirect to https missed");
    require(!readHttpAnswer("HTTP/1.1 301 Moved\r\nLocation: http://b.example/https://\r\n\r\n").redirectsToHttps, "redirect to http taken for https");
    for (const char *broken : {"", "HTTP/", "HTTP/1.1", "HTTP/1.1 ", "HTTP/1.1 2", "HTTP/1.1 abc x", "\x15\x03\x01", "SSH-2.0-x"})
        require(readHttpAnswer(broken).attraccess == false && readHttpAnswer(broken).redirectsToHttps == false, "garbage accepted");
    require(readHttpAnswer("SSH-2.0-OpenSSH 200 x").httpStatus == 0, "not HTTP");

    require(sizeof(TLS_GREETING) == 5u + TLS_GREETING[4] && sizeof(TLS_GREETING) == 9u + TLS_GREETING[8], "greeting lengths do not add up");
    const uint8_t alert[] = {0x15, 0x03, 0x03}, http[] = {'H', 'T', 'T'};
    require(isTlsAnswer(alert, 3) && !isTlsAnswer(http, 3) && !isTlsAnswer(alert, 1), "TLS answer");
}

using Status = ProblemPolicy::Status;
static const Status waiting{.networkUp = true};
static const Status ready{.networkUp = true, .ready = true};

static void policy()
{
    // Never connected: the cause shows after its number of equal failures.
    ProblemPolicy fresh;
    fresh.tick(waiting, 0);
    for (int i = 0; i < 2; ++i) fresh.onFailure(Cause::Unreachable, false);
    fresh.tick(waiting, 20000);
    require(fresh.shown() == Cause::None, "shown after two timeouts");
    fresh.onFailure(Cause::Unreachable, false);
    fresh.tick(waiting, 40000);
    require(fresh.shown() == Cause::Unreachable, "not shown after three timeouts");

    // One odd failure does not replace it, two equal ones do.
    fresh.onFailure(Cause::ServerDown, false);
    fresh.tick(waiting, 50000);
    fresh.onFailure(Cause::Unreachable, false);
    fresh.tick(waiting, 60000);
    require(fresh.shown() == Cause::Unreachable, "one odd failure changed the screen");
    fresh.onFailure(Cause::ServerDown, false);
    fresh.onFailure(Cause::ServerDown, false);
    fresh.tick(waiting, 80000);
    require(fresh.shown() == Cause::ServerDown, "the new cause did not show");
    fresh.tick(ready, 90000);
    require(fresh.shown() == Cause::None, "still shown after the connection came back");

    // It was connected: an outage below one minute shows nothing.
    fresh.tick(waiting, 100000);
    for (int i = 0; i < 4; ++i) fresh.onFailure(Cause::ServerDown, false);
    fresh.tick(waiting, 159000);
    require(fresh.shown() == Cause::None && !fresh.takeAttemptRequest(), "shown within the first minute of an outage");
    // Then one more attempt decides: the server may be back since the last one.
    fresh.tick(waiting, 160000);
    require(fresh.shown() == Cause::None && fresh.takeAttemptRequest(), "no attempt at the end of the quiet minute");
    fresh.tick(waiting, 161000);
    require(fresh.shown() == Cause::None && !fresh.takeAttemptRequest(), "shown for failures of the quiet minute");
    fresh.onFailure(Cause::ServerDown, false);
    fresh.tick(waiting, 162000);
    require(fresh.shown() == Cause::ServerDown, "not shown after a minute");

    // Another address while connected: the old connection is still up for a moment, and the new one gets no quiet minute.
    ProblemPolicy moved;
    moved.tick(ready, 0);
    moved.settingsChanged(1000);
    moved.tick(ready, 1500);
    moved.tick(waiting, 2000);
    for (int i = 0; i < 2; ++i) moved.onFailure(Cause::Address, false);
    moved.tick(waiting, 15000);
    require(moved.shown() == Cause::Address, "a new address got the quiet minute of the old connection");
    // One that stays up is a working connection again.
    moved.tick(ready, 20000);
    moved.settingsChanged(21000);
    moved.tick(ready, 21000 + ProblemPolicy::LEAVING_MS);
    moved.tick(waiting, 45000);
    for (int i = 0; i < 2; ++i) moved.onFailure(Cause::ServerDown, false);
    moved.tick(waiting, 46000);
    require(moved.shown() == Cause::None, "no quiet minute after the settings were saved");

    // No link: after a minute; gone as soon as the link is back.
    ProblemPolicy cable;
    cable.tick({}, 0);
    cable.tick({}, 59999);
    require(cable.shown() == Cause::None, "network shown too early");
    cable.tick({}, 60000);
    require(cable.shown() == Cause::Network, "network not shown");
    cable.tick(waiting, 61000);
    require(cable.shown() == Cause::None, "network still shown with a link");

    // A certificate search shows nothing until it is over, and takes down an error that no longer holds.
    ProblemPolicy search;
    search.tick(waiting, 0);
    for (int i = 0; i < 19; ++i) search.onFailure(Cause::Certificate, true);
    search.tick(waiting, 1000);
    require(search.shown() == Cause::None, "shown during the search");
    search.onFailure(Cause::Certificate, false);
    search.tick(waiting, 2000);
    require(search.shown() == Cause::Certificate, "not shown after the search");
    for (int i = 0; i < 5; ++i) search.onFailure(Cause::Certificate, true);
    search.tick(waiting, 3000);
    require(search.shown() == Cause::Certificate, "the next search took the error down");
    for (int i = 0; i < 2; ++i) search.onFailure(Cause::SslMismatch, false);
    search.tick(waiting, 4000);
    require(search.shown() == Cause::SslMismatch, "switch not shown");
    for (int i = 0; i < 2; ++i) search.onFailure(Cause::Certificate, true);
    search.tick(waiting, 5000);
    require(search.shown() == Cause::None, "a cured error stayed during the search");

    // A search that ends in the quiet first minute of an outage is shown after it, not after the next whole search.
    ProblemPolicy outage;
    outage.tick(ready, 0);
    outage.tick(waiting, 1000);
    outage.onFailure(Cause::Certificate, false);
    outage.tick(waiting, 42000);
    require(outage.shown() == Cause::None, "shown in the first minute");
    for (int i = 0; i < 5; ++i) outage.onFailure(Cause::Certificate, true);
    outage.tick(waiting, 61000);
    outage.onFailure(Cause::Certificate, true);
    outage.tick(waiting, 62000);
    require(outage.shown() == Cause::Certificate, "the next search hid the finished one");

    // "Try again": the error stays, and the very next answer counts.
    ProblemPolicy again;
    again.tick(waiting, 0);
    for (int i = 0; i < 3; ++i) again.onFailure(Cause::Unreachable, false);
    again.tick(waiting, 1);
    again.retry(10);
    again.tick(waiting, 20);
    require(again.retrying() && again.shown() == Cause::Unreachable, "not trying");
    again.onFailure(Cause::ServerDown, false);
    again.tick(waiting, 30);
    require(!again.retrying() && again.shown() == Cause::ServerDown, "the answer to the retry did not show");
    again.retry(40);
    again.tick(waiting, 40 + ProblemPolicy::RETRY_LIMIT_MS);
    require(!again.retrying(), "the retry never ended");
    again.retry(200000);
    again.tick({}, 200000 + ProblemPolicy::RETRY_WITHOUT_NETWORK_MS);
    require(!again.retrying(), "the retry without a network never ended");

    // The secure session: a transport error is more specific, and a retry waits for a new report.
    ProblemPolicy session;
    session.tick({.networkUp = true, .session = Cause::ServerUntrusted, .sessionReports = 1}, 0);
    require(session.shown() == Cause::ServerUntrusted, "session problem not shown");
    session.retry(10);
    session.tick({.networkUp = true, .session = Cause::ServerUntrusted, .sessionReports = 1}, 20);
    require(session.retrying(), "the old report answered the retry");
    session.tick({.networkUp = true, .session = Cause::ServerUntrusted, .sessionReports = 2}, 30);
    require(!session.retrying() && session.shown() == Cause::ServerUntrusted, "the new report did not answer the retry");

    // Another address: the error of the old server goes, and only a new report is about the new one.
    const Status old{.networkUp = true, .session = Cause::ServerUntrusted, .sessionReports = 2};
    session.tick(old, 40);
    session.settingsChanged(50);
    session.tick(old, 60);
    require(session.shown() == Cause::None, "the old server's session error was shown for the new address");
    session.tick({.networkUp = true, .session = Cause::ServerUntrusted, .sessionReports = 3}, 70);
    require(session.shown() == Cause::ServerUntrusted, "the new server's session error was not shown");

    // A reader that was connected shows it after the quiet minute.
    ProblemPolicy replaced;
    replaced.tick(ready, 0);
    replaced.tick({.networkUp = true, .session = Cause::SessionFailed, .sessionReports = 1}, 1000);
    require(replaced.shown() == Cause::None, "session problem shown in the first minute");
    replaced.tick({.networkUp = true, .session = Cause::SessionFailed, .sessionReports = 1}, 61000);
    replaced.tick({.networkUp = true, .session = Cause::SessionFailed, .sessionReports = 2}, 62000);
    require(replaced.shown() == Cause::SessionFailed, "session problem not shown after the first minute");

    ProblemPolicy redirect;
    for (int i = 0; i < 2; ++i) redirect.onFailure(Cause::SslMismatch, false);
    redirect.tick({.networkUp = true, .session = Cause::SessionFailed, .sessionReports = 2}, 0);
    require(redirect.shown() == Cause::SslMismatch, "the session hid the real cause");

    // After a restart by the watchdog the error is back at once.
    ProblemPolicy resumed;
    resumed.resumeOutage();
    resumed.tick(waiting, 0);
    resumed.onFailure(Cause::Unreachable, false);
    resumed.tick(waiting, 1);
    require(resumed.shown() == Cause::Unreachable, "the error did not come back after the restart");
    resumed.onFailure(Cause::ServerDown, false);
    resumed.tick(waiting, 2);
    require(resumed.shown() == Cause::Unreachable, "one odd failure after the restart changed the screen");
}

// The QR code opens a section of the documentation. scripts/docs/connection-help.test.mjs checks that each exists.
static void causes()
{
    // What the LED guide and the web wizard tell people to count.
    const auto blinks = [](std::initializer_list<Cause> list, uint8_t count) {
        for (const Cause cause : list) require(blinkCount(cause) == count, std::string("wrong count for ") + code(cause));
    };
    blinks({Cause::Unreachable, Cause::ServerDown}, 1);
    blinks({Cause::ProxyWebsocket, Cause::Address, Cause::SslMismatch, Cause::SessionFailed, Cause::ServerUntrusted}, 2);
    blinks({Cause::Certificate}, 3);
    blinks({Cause::Network}, 4);
    blinks({Cause::ReaderModule}, 5);

    std::set<std::string> codes;
    for (const Cause cause : ALL_CAUSES)
    {
        require(codes.insert(code(cause)).second, std::string("bad cause ") + code(cause));
        for (const char *language : {"en", "de"})
            require(helpUrl(cause, language) ==
                        std::string("https://docs.attraccess.com/") + language + "/attractap/connection-help#" + code(cause), "help address");
    }
}

int main()
{
    try
    {
        attempts();
        answers();
        policy();
        causes();
    }
    catch (const std::exception &error)
    {
        std::cerr << error.what() << '\n';
        return 1;
    }
    std::cout << "Connection help names the cause of every failed attempt\n";
}
