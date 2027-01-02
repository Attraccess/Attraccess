#include "AdaptiveCertManager.hpp"
#include "../../certs/ca_index.hpp"

#ifdef ATTRACTAP_LAB_CA
// Lab images (main/CMakeLists.txt, ATTRACTAP_LAB_CA) also trust the device-lab CA of the HIL wss mode.
// It comes first so the lab API's certificate verifies on the first attempt instead of after a sweep.
extern const char attractap_lab_ca_pem[] asm("_binary_attractap_lab_ca_pem_start");
static const CACertInfo LAB_CA = {"Attractap Device Lab CA (lab builds only)", "attractap_lab_ca.pem", attractap_lab_ca_pem};
static constexpr int CERT_COUNT = CA_CERT_COUNT + 1;
static const CACertInfo &certAt(int index) { return index == 0 ? LAB_CA : ca_certificates[index - 1]; }
#else
static constexpr int CERT_COUNT = CA_CERT_COUNT;
static const CACertInfo &certAt(int index) { return ca_certificates[index]; }
#endif

// Preference keys
const char *AdaptiveCertManager::PREF_NAMESPACE = "cert_mgr";
const char *AdaptiveCertManager::PREF_SUCCESSFUL_CERT = "success_cert";
const char *AdaptiveCertManager::PREF_SUCCESSFUL_CERT_NAME = "success_name";
const char *AdaptiveCertManager::PREF_SUCCESSFUL_HOST = "success_host";

AdaptiveCertManager::AdaptiveCertManager()
    : currentCertIndex(0), successfulCertIndex(-1), freshSearch(false), initialized(false), rememberedCertFailureCount(0), logger("AdaptiveCertManager")
{
}

AdaptiveCertManager::~AdaptiveCertManager()
{
    if (initialized)
    {
        preferences.end();
    }
}

bool AdaptiveCertManager::begin()
{
    if (initialized)
    {
        return true;
    }

    bool success = preferences.begin(PREF_NAMESPACE, false);
    if (success)
    {
        initialized = true;
        logger.infof("Initialized with namespace '%s'", PREF_NAMESPACE);

        loadSuccessfulCertIndexFromPreferences();
    }
    else
    {
        logger.errorf("Failed to initialize preferences with namespace '%s'", PREF_NAMESPACE);
    }

    return success;
}

void AdaptiveCertManager::reset()
{
    currentCertIndex = 0;
    freshSearch = false;
    successfulCertIndex = -1;
    successfulServerKey.clear();
    rememberedCertFailureCount = 0;
    preferences.remove(PREF_SUCCESSFUL_CERT);
    preferences.remove(PREF_SUCCESSFUL_CERT_NAME);
    preferences.remove(PREF_SUCCESSFUL_HOST);
    logger.info("Certificate lock cleared, reset to first certificate");
}

bool AdaptiveCertManager::isLocked() const
{
    return successfulCertIndex >= 0;
}

const char *AdaptiveCertManager::getCurrentCertName() const
{
    if (!isValidCertIndex(currentCertIndex))
    {
        return "Invalid";
    }

    return certAt(currentCertIndex).name;
}

int AdaptiveCertManager::getCurrentCertIndex() const
{
    return currentCertIndex;
}

int AdaptiveCertManager::getCertCount() const
{
    return CERT_COUNT;
}

int AdaptiveCertManager::getRememberedFailureCount() const
{
    return rememberedCertFailureCount;
}

void AdaptiveCertManager::loadSuccessfulCertIndexFromPreferences()
{
    if (!initialized)
    {
        logger.error("Cannot load - not initialized");
        return;
    }

    logger.info("Loading certificate");

    successfulCertIndex = preferences.getInt(PREF_SUCCESSFUL_CERT, -1);
    successfulServerKey = preferences.getString(PREF_SUCCESSFUL_HOST);

    // Sanitize here, the only place a locked index enters: a firmware update may
    // have shrunk the CA list, and an out-of-range lock would otherwise be kept
    // forever (markFailure never unlocks). Drop it and sweep fresh instead.
    if (successfulCertIndex >= 0 && !isValidCertIndex(successfulCertIndex))
    {
        logger.errorf("Stored certificate index %d is out of range (max %d), clearing lock",
                      successfulCertIndex, CERT_COUNT - 1);
        this->reset();
        return;
    }

    // A firmware update may also have reordered the list, leaving the index in
    // range but pointing at a different CA. The stored name catches that; a lock
    // from a firmware that did not record the name adopts the current one (same
    // rationale as the server-key adoption in ensureLockMatchesServer).
    if (successfulCertIndex >= 0)
    {
        std::string storedCertName = preferences.getString(PREF_SUCCESSFUL_CERT_NAME);
        const char *currentName = certAt(successfulCertIndex).name;
        if (storedCertName.empty())
        {
            preferences.putString(PREF_SUCCESSFUL_CERT_NAME, currentName);
        }
        else if (storedCertName != currentName)
        {
            logger.errorf("Stored certificate index %d now maps to '%s' (was '%s'), clearing lock",
                          successfulCertIndex, currentName, storedCertName.c_str());
            this->reset();
            return;
        }
    }

    if (successfulCertIndex >= 0)
    {
        logger.infof("Found locked certificate: index %d", successfulCertIndex);
    }
    else
    {
        logger.info("No locked certificate found");
    }
}

void AdaptiveCertManager::saveSuccessfulCertIndexToPreferences(int certIndex)
{
    if (!initialized || !isValidCertIndex(certIndex))
    {
        logger.errorf("Cannot save - initialized:%d, validIndex:%d",
                      initialized, isValidCertIndex(certIndex));
        return;
    }

    logger.infof("Saving certificate, index %d", certIndex);

    size_t bytesWritten = preferences.putInt(PREF_SUCCESSFUL_CERT, certIndex);

    if (bytesWritten > 0)
    {
        logger.infof("Successfully saved certificate: index %d (%zu bytes)",
                     certIndex, bytesWritten);
    }
    else
    {
        logger.errorf("ERROR - Failed to save certificate: index %d",
                      certIndex);
    }
}

bool AdaptiveCertManager::isValidCertIndex(int index) const
{
    logger.debugf("isValidCertIndex: %d", index);
    return index >= 0 && index < CERT_COUNT;
}

bool AdaptiveCertManager::getCertificate(const char **certData)
{
    return getCertificate(certData, nullptr);
}

bool AdaptiveCertManager::getCertificate(const char **certData, const char **certName)
{
    if (!initialized || !certData)
    {
        logger.error("Invalid parameters");
        return false;
    }

    logger.infof("Available certificates: %d", CERT_COUNT);

    // A locked (once-successful) certificate is always used, no matter how often
    // it failed since: connect failures with a known-good cert mean the server is
    // unreachable, not that another CA would help. Only reset() or the success of
    // another one in a fresh search replaces it.
    if (!freshSearch && successfulCertIndex >= 0 && isValidCertIndex(successfulCertIndex))
    {
        currentCertIndex = successfulCertIndex;
        logger.infof("Using locked certificate (index %d, failure count: %d)",
                     currentCertIndex, rememberedCertFailureCount);
    }
    else
    {
        // No locked certificate, iterate the list
        logger.info("No locked certificate in use, continuing the search");
    }

    if (!isValidCertIndex(currentCertIndex))
    {
        logger.errorf("No certificates available (index %d, max %d)",
                      currentCertIndex, CERT_COUNT);
        currentCertIndex = 0;
        rememberedCertFailureCount = 0;
        return false;
    }

    logger.debug("Writing cert data to pointer");
    // Configure WebSocket with current certificate
    *certData = certAt(currentCertIndex).data;

    if (certName)
    {
        logger.debug("Writing cert name to pointer");
        *certName = certAt(currentCertIndex).name;
    }

    const char *currentCertName = getCurrentCertName();
    logger.infof("Configured with certificate: %s (index %d/%d)",
                 currentCertName, currentCertIndex, CERT_COUNT - 1);

    return true;
}

void AdaptiveCertManager::markSuccess(const std::string &serverKey)
{
    if (!initialized)
    {
        return;
    }

    const char *certName = getCurrentCertName();
    logger.infof("Certificate successful: %s (index %d, server %s)",
                 certName, currentCertIndex, serverKey.c_str());

    successfulCertIndex = currentCertIndex;
    successfulServerKey = serverKey;
    rememberedCertFailureCount = 0; // Reset failure counter on success
    freshSearch = false;
    searchedByItself = false;

    saveSuccessfulCertIndexToPreferences(currentCertIndex);
    // The name guards the lock against the CA list being reordered by a
    // firmware update: an index alone would silently point at a different CA.
    preferences.putString(PREF_SUCCESSFUL_CERT_NAME, certName);
    preferences.putString(PREF_SUCCESSFUL_HOST, serverKey);
}

void AdaptiveCertManager::ensureLockMatchesServer(const std::string &serverKey)
{
    if (!initialized)
    {
        return;
    }

    if (searchServerKey != serverKey)
    {
        if (!searchServerKey.empty() && !isLocked()) currentCertIndex = 0;
        searchServerKey = serverKey;
    }

    if (successfulCertIndex < 0)
    {
        return;
    }

    if (successfulServerKey.empty())
    {
        // Lock from a firmware that did not track the server yet: it was
        // successful against the currently configured server, so adopt the key
        // instead of forcing the whole fleet through a fresh sweep after OTA.
        successfulServerKey = serverKey;
        preferences.putString(PREF_SUCCESSFUL_HOST, serverKey);
        logger.infof("Adopted server %s for existing certificate lock", serverKey.c_str());
        return;
    }

    if (successfulServerKey != serverKey)
    {
        logger.infof("API server changed (%s -> %s), clearing certificate lock",
                     successfulServerKey.c_str(), serverKey.c_str());
        this->reset();
    }
}

void AdaptiveCertManager::startFreshSearch()
{
    currentCertIndex = 0;
    freshSearch = true;
    rememberedCertFailureCount = 0;
    logger.info("Searching the whole certificate list again");
}

bool AdaptiveCertManager::markFailure()
{
    if (!initialized)
    {
        logger.error("Not initialized, cannot try next certificate");
        return false;
    }

    const char *failedCertName = getCurrentCertName();

    // A locked certificate is not given up on: only another one that works replaces it, or reset().
    // It counts as failed from the second time in a row on.
    if (successfulCertIndex >= 0 && !freshSearch)
    {
        rememberedCertFailureCount++;
        logger.infof("Locked certificate failed: %s (index %d, failure count: %d); keeping it",
                     failedCertName, currentCertIndex, rememberedCertFailureCount);
        if (rememberedCertFailureCount < LOCKED_FAILURES_BEFORE_ERROR) return false;
        if (!searchedByItself)
        {
            searchedByItself = true;
            startFreshSearch();
        }
        return true;
    }

    // Regular iteration through certificates
    logger.infof("Certificate failed during the search: %s (index %d/%d)",
                 failedCertName, currentCertIndex, CERT_COUNT - 1);
    currentCertIndex++;

    bool exhausted = false;
    if (!isValidCertIndex(currentCertIndex))
    {
        logger.errorf("No more certificates to try (reached index %d, max %d)",
                      currentCertIndex, CERT_COUNT - 1);
        currentCertIndex = 0;
        freshSearch = false; // a locked certificate is in use again
        exhausted = true;
    }

    const char *nextCertName = getCurrentCertName();
    logger.infof("Trying next certificate: %s (index %d/%d)",
                 nextCertName, currentCertIndex, CERT_COUNT - 1);

    return exhausted;
}
