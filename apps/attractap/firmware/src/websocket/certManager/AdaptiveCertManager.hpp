#pragma once

#include <string>
#include "../../settings/kvstore.hpp"

#include <esp_websocket_client.h>
#include "../../logger/logger.hpp"

class AdaptiveCertManager
{
public:
    AdaptiveCertManager();
    ~AdaptiveCertManager();

    // Initialize the certificate manager
    bool begin();

    // Get certificate data and name
    bool getCertificate(const char **certData);
    bool getCertificate(const char **certData, const char **certName);

    // Mark current certificate as successful. Locks the decision for the given
    // server (hostname:port): from now on only this certificate is used until
    // reset() is called or the server changes.
    void markSuccess(const std::string &serverKey);

    // Clear the lock when it was established against a different server (the API address changed), and start an
    // unfinished search for another server over. Locks from firmware versions that did not track the server adopt the
    // given key instead of being cleared.
    void ensureLockMatchesServer(const std::string &serverKey);

    // Try the whole list again although a certificate is locked. The lock stays as it is
    // unless another certificate succeeds.
    void startFreshSearch();

    // The server's certificate did not verify against the current one: try the next.
    // Call it for nothing else - a server that does not answer says nothing about its certificate.
    // Returns true when the error is certain: the full list was tried, or the locked certificate failed twice in a
    // row. That second failure starts one fresh search by itself: the server may have moved to another authority, and
    // not every device has a button to ask for it. The lock stays unless that search finds another one.
    bool markFailure();

    // Clear the locked certificate and restart the search from the first one.
    void reset();

    // Whether a certificate is locked (successfully used at least once).
    bool isLocked() const;
    // Whether failures move on through the list: nothing locked, or a fresh search was asked for.
    bool isSearching() const { return !isLocked() || freshSearch; }

    // Get current certificate info
    const char *getCurrentCertName() const;
    int getCurrentCertIndex() const;
    // Total number of available CA certificates.
    int getCertCount() const;
    // How many times the locked certificate has failed in a row.
    int getRememberedFailureCount() const;

private:
    KVStore preferences;
    int currentCertIndex;
    int successfulCertIndex;
    std::string successfulServerKey;
    std::string searchServerKey;
    bool freshSearch;
    bool searchedByItself = false; // once per start, and again after the next success
    bool initialized;
    int rememberedCertFailureCount;
    mutable Logger logger;

    // A locked certificate is only reported as failed when it failed this often in a row.
    static const int LOCKED_FAILURES_BEFORE_ERROR = 2;

    // Preference keys
    static const char *PREF_NAMESPACE;
    static const char *PREF_SUCCESSFUL_CERT;
    static const char *PREF_SUCCESSFUL_CERT_NAME;
    static const char *PREF_SUCCESSFUL_HOST;

    // Internal methods
    void loadSuccessfulCertIndexFromPreferences();
    void saveSuccessfulCertIndexToPreferences(int certIndex);
    bool isValidCertIndex(int index) const;
};
