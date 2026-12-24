#pragma once
#include "../dependencies.hpp"
#include "runtime.hpp"
#include "../stop_warnings.hpp"
#include <atomic>
#include <vector>

struct ApplicationSessionState : protected ApplicationRuntimeState
{
protected:
#if defined(HAS_LVGL_DISPLAY)
std::atomic<bool> sessionSummaryActive{false};
bool sessionSummaryVisible = false;
std::atomic<bool> sessionSummaryDismissRequested{false};
uint32_t sessionSummaryShownAt = 0;
uint32_t sessionSummaryTouchSequence = 0;
// The summary of a session ended from the page of sessions elsewhere returns there; a card on it still signs out.
bool sessionSummaryReturnsToPage = false;
#endif

// Pages about other sessions (application_sessions.cpp).
#if defined(HAS_LVGL_DISPLAY)
// What the page of other sessions showed last, to notice rights taken away meanwhile.
bool managesAllOtherSessions = false;
std::vector<uint32_t> shownOtherSessions;
// The session chosen last on that page or to extend, with its person's name.
uint32_t otherUsageId = 0;
std::string otherSessionName;
// Its action failed or extended it: the refreshed list decides what the page says about it.
uint32_t failedOtherUsageId = 0;
uint32_t extendedOtherUsageId = 0;
#endif

// Warnings before an automatic stop (application_stop_warnings.cpp).
#if defined(HAS_LVGL_DISPLAY)
StopWarnings stopWarnings;
// The last warning fired and its full screen was not shown yet.
bool stopWarningPending = false;
uint32_t stopWarningShownAt = 0;
// The machines a card was held against a warning of, until the card holder's own list arrives.
std::vector<uint32_t> warnedResourceIds;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t timeOfUnlockedMs;
#endif

#if defined(HAS_LVGL_DISPLAY)
const uint32_t UNLOCKED_TIMEOUT_MS = 30000;
// Longer than the flow itself waits for the card, so its own end comes first.
const uint32_t INTRODUCTION_CARD_TIMEOUT_MS = 65000;
const uint32_t DOCUMENTATION_TIMEOUT_MS = 120000;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t timeOfResourceSelectionMs;
#endif

#if defined(HAS_LVGL_DISPLAY)
const uint32_t RESOURCE_SELECTION_TIMEOUT_MS = 10000;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint8_t resourceCount = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool resourceIsSelected = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool returnToListAfterAction = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool waitingForResourceRefresh = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t resourceRefreshRequestId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
    FirmwareI18n::Text actionCompletionMessage;
    // The resource whose picture the "usage started" result shows (0: none, the check ring).
    uint32_t actionCompletionPictureId = 0;
    // The session ended, but its maintenance request was not filed or the machine may still be on: the completion is a
    // warning with this text, not a success. Empty: a success.
    FirmwareI18n::Text actionCompletionWarning;
    // What the completion screen names: the resource, or for a project switch where the session is booked now.
    std::string completionSubject;
    // The billing total screen already answers the action; the completion screen must not replace it.
    bool billingSummaryShown = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
// What routing depends on. A status screen the application raised keeps routing
// from replacing it for as long as this is unchanged.
struct RoutingKey
{
    applicationState_t state;
    bool unlocked;
    bool resourceIsSelected;
    uint32_t selectedResourceId;
    bool operator==(const RoutingKey &) const = default;
};
bool statusHeld = false;
RoutingKey statusHoldKey{};
// Leaving a status screen without a screen to return to: route from the state again.
bool rerouteRequested = false;
// A top-up request was sent; only its refusal reopens the top-up screen.
bool topUpPending = false;
// A usage-form page was submitted and its result is outstanding.
bool formPageSubmitPending = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool cardAuthenticationPending = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t cardAuthenticationStartedAt = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t authenticationResourceId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
std::string pendingUiAction;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t pendingUiResourceId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t pendingUiStartedAt = 0;
#endif

#if !(defined(HAS_LVGL_DISPLAY))
bool resourceIsDoor = false;
#endif

#if !(defined(HAS_LVGL_DISPLAY))
bool resourceIsAccessOnlyDoor = false;
#endif

uint32_t selectedResourceId = 0;

#if !defined(HAS_LVGL_DISPLAY)
bool cardDetected = false;
#endif

#if !defined(HAS_LVGL_DISPLAY)
bool cardRemoved = false;
#endif

#if !defined(HAS_LVGL_DISPLAY)
unsigned long cardDetectionTimeMs = 0;
#endif

#if !defined(HAS_LVGL_DISPLAY)
bool cardPresentationWasLong = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool selectedResourceChanged = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
API::ResourceList resourceList;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool resourceListUpdated = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
API::ProjectsOfUserResponse projectsOfUserResponse;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool projectsOfUserResponseUpdated = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t selectedProjectId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
std::string selectedProjectName;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t projectsCurrentPage = 1;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t projectsTotalCount = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool projectsHasMore = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
std::string currentProjectsUser;
#endif
};
