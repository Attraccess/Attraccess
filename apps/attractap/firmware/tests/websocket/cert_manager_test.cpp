#include "websocket/certManager/AdaptiveCertManager.hpp"

#include <iostream>
#include <map>
#include <stdexcept>

// Flash memory that outlives a manager, as it outlives a restart.
static std::map<std::string, std::string> flash;
bool KVStore::begin(const char *, bool) { return true; }
void KVStore::end() {}
std::string KVStore::getString(const char *key, const std::string &fallback) { return flash.count(key) ? flash[key] : fallback; }
int32_t KVStore::getInt(const char *key, int32_t fallback) { return flash.count(key) ? std::stoi(flash[key]) : fallback; }
size_t KVStore::putString(const char *key, const std::string &value)
{
    flash[key] = value;
    return value.size();
}
size_t KVStore::putInt(const char *key, int32_t value)
{
    flash[key] = std::to_string(value);
    return sizeof value;
}
bool KVStore::remove(const char *key) { return flash.erase(key) != 0; }

Logger::Logger(const char *name) : name(name) {}
void Logger::error(const char *) {}
void Logger::errorf(const char *, ...) {}

static void require(bool condition, const char *message)
{
    if (!condition) throw std::runtime_error(message);
}

// The certificate the next attempt at `server` uses.
static std::string next(AdaptiveCertManager &manager, const char *server = "a.example:443")
{
    manager.ensureLockMatchesServer(server);
    const char *pem = nullptr;
    require(manager.getCertificate(&pem), "no certificate");
    return pem;
}

static void search()
{
    flash.clear();
    AdaptiveCertManager manager;
    manager.begin();
    require(next(manager) == "pem-a" && !manager.markFailure(), "the search did not start at the first certificate");
    require(next(manager) == "pem-b" && next(manager) == "pem-b", "an attempt without a certificate error moved the search on");
    require(!manager.markFailure() && next(manager) == "pem-c", "the search did not go on");
    require(manager.markFailure(), "the end of the list was not reported");
    require(next(manager) == "pem-a", "the next search did not start over");

    // Another server: an unfinished search begins again.
    manager.markFailure();
    require(next(manager, "b.example:443") == "pem-a", "a new address went on in the middle of the list");

    // The last one of the list works, is kept over a restart, and only for its server.
    manager.markFailure();
    next(manager, "b.example:443");
    manager.markFailure();
    require(next(manager, "b.example:443") == "pem-c", "the last certificate was not tried");
    manager.markSuccess("b.example:443");
    AdaptiveCertManager restarted;
    restarted.begin();
    require(restarted.isLocked() && next(restarted, "b.example:443") == "pem-c", "the lock did not survive the restart");
    require(next(restarted, "a.example:443") == "pem-a" && !restarted.isLocked(), "the lock went to another server");
}

static void locked()
{
    flash.clear();
    AdaptiveCertManager manager;
    manager.begin();
    next(manager);
    manager.markFailure();
    next(manager);
    manager.markSuccess("a.example:443");

    // The second failure in a row is certain. It starts one search by itself, and the certificate is kept after that.
    require(!manager.markFailure() && next(manager) == "pem-b", "one failure of a proven certificate counted");
    require(manager.markFailure() && manager.isSearching() && next(manager) == "pem-a", "two failures did not count, or started no search");
    for (int i = 0; i < 2; ++i) require(!manager.markFailure(), "the search ended early");
    next(manager);
    require(manager.markFailure() && next(manager) == "pem-b", "the search lost the proven certificate");
    for (int i = 0; i < 3; ++i) manager.markFailure();
    require(!manager.isSearching() && next(manager) == "pem-b", "the reader searched again and again");

    // "Try again" searches the whole list, and a search that finds nothing leaves the old lock.
    manager.startFreshSearch();
    require(manager.isSearching() && next(manager) == "pem-a", "no fresh search");
    for (int i = 0; i < 2; ++i) require(!manager.markFailure(), "the fresh search ended early");
    next(manager);
    require(manager.markFailure() && !manager.isSearching() && next(manager) == "pem-b", "the fresh search lost the lock");

    // One that succeeds replaces it.
    manager.startFreshSearch();
    next(manager);
    manager.markSuccess("a.example:443");
    AdaptiveCertManager restarted;
    restarted.begin();
    require(next(restarted) == "pem-a", "the certificate of the fresh search was not kept");
}

// The server moved to another authority, and nobody can press "Try again" on a Lite or a bridge.
static void newAuthority()
{
    flash.clear();
    AdaptiveCertManager manager;
    manager.begin();
    next(manager);
    manager.markSuccess("a.example:443");
    for (int i = 0; i < 2; ++i)
    {
        next(manager);
        manager.markFailure();
    }
    next(manager);
    manager.markFailure();
    require(next(manager) == "pem-b", "the search did not reach the new authority");
    manager.markSuccess("a.example:443");
    AdaptiveCertManager restarted;
    restarted.begin();
    require(next(restarted) == "pem-b", "the new authority was not kept");
    // After a success the next change is searched for again.
    for (int i = 0; i < 2; ++i) manager.markFailure();
    require(manager.isSearching(), "no search for the second change");
}

int main()
{
    try
    {
        search();
        locked();
        newAuthority();
    }
    catch (const std::exception &error)
    {
        std::cerr << error.what() << '\n';
        return 1;
    }
    std::cout << "The certificate search tries every authority and keeps the one that works\n";
}
