#pragma once
#include "../dependencies.hpp"
#include "cards.hpp"

struct ApplicationRuntimeState : protected ApplicationCardsState
{
protected:
ExternalStates_t externalState = EXTERNAL_STATE_NONE;

#if defined(HAS_LVGL_DISPLAY)
static constexpr uint32_t ENROLLMENT_TIMEOUT_MS = 30000;
#endif

#if defined(DEMO_MODE)
volatile bool demoPendingScanActive = false;
#endif

#if defined(DEMO_MODE)
volatile bool demoPendingScanReady = false;
#endif

#if defined(DEMO_MODE)
std::string demoScanUid;
#endif

API::CardAuthenticationDetailsResponse cardAuthenticationData;

int firmwareUpdateProgressPct = 0;

std::string availableFirmwareVersion;

struct BootDiagnostics_t
    {
        uint32_t magic;
        uint8_t resetReason;
        uint32_t uptimeMs;
        uint32_t freeInternalHeap;
        uint32_t largestFreeBlock;
        bool websocketConnected;
        bool wifiConnected;
    };

KVStore bootDiagPreferences;

uint32_t lastBootSnapshotMs = 0;

#if defined(HAS_LVGL_DISPLAY)
uint32_t bootTime;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool bootDone = false;
#endif

bool unlocked = false;

enum applicationState_t
    {
#ifdef HAS_LVGL_DISPLAY
        APPLICATION_STATE_BOOT,
        APPLICATION_STATE_PIN_NOT_SET,
#endif
        APPLICATION_STATE_CONFIGURATION_REQUIRED,
        APPLICATION_STATE_INIT,
        // Waiting for an admin to approve the rotating pairing code (or "Pairing removed").
        APPLICATION_STATE_PENDING_APPROVAL,
        APPLICATION_STATE_CUSTOM,
#ifdef HAS_LVGL_DISPLAY
        APPLICATION_STATE_LOCKED,
        // Full-screen error: no connection to the server, or no card reader module.
        APPLICATION_STATE_PROBLEM,
#endif
        APPLICATION_STATE_AUTHENTICATE_CARD,
        APPLICATION_STATE_NO_RESOURCES,
#ifdef HAS_LVGL_DISPLAY
        APPLICATION_STATE_RESOURCE_LIST,
        APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED,
        APPLICATION_STATE_UNLOCKED,
        APPLICATION_STATE_SESSION_SUMMARY,
        APPLICATION_STATE_ENROLLMENT,
        APPLICATION_STATE_RESET,
        APPLICATION_STATE_SUPERVISION,
        APPLICATION_STATE_MASS_INTRODUCTION,
        APPLICATION_STATE_TOP_UP,
        APPLICATION_STATE_PLUGIN_SCREEN,
        // The card holder's sessions on machines of other readers, and other people's on a shared machine.
        APPLICATION_STATE_SESSIONS_ELSEWHERE,
        APPLICATION_STATE_OTHER_SESSIONS,
        // The full-screen warning before sessions stop by themselves; nobody is signed in.
        APPLICATION_STATE_STOP_WARNING,
#else
        APPLICATION_STATE_WAIT_FOR_CARD,
#endif
        APPLICATION_STATE_FIRMWARE_UPDATE
    };

#if defined(HAS_LVGL_DISPLAY)
applicationState_t state = APPLICATION_STATE_BOOT;
#endif

#if !(defined(HAS_LVGL_DISPLAY))
applicationState_t state = APPLICATION_STATE_INIT;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t pauseStartMs = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t accumulatedPauseMs = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint16_t actionInProgressCount = 0;
#endif
};
