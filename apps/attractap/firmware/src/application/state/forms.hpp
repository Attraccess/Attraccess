#pragma once
#include "../dependencies.hpp"
#include "session.hpp"
#ifdef HAS_LVGL_DISPLAY
#include "../../display/ui/ui_screen_flow.hpp"
#endif
#if defined(HAS_WS2812_LED) && !defined(HAS_LVGL_DISPLAY)
#include "../lite_step.hpp"
#endif

struct ApplicationFormsState : protected ApplicationSessionState
{
protected:
#if defined(HAS_LVGL_DISPLAY)
enum pending_action_t
    {
        PENDING_ACTION_NONE,
        PENDING_ACTION_START_SESSION,
        PENDING_ACTION_STOP_SESSION,
        PENDING_ACTION_SWITCH_PROJECT,
    };
#endif

#if defined(HAS_LVGL_DISPLAY)
pending_action_t pendingActionType = PENDING_ACTION_NONE;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t pendingActionResourceId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t pendingActionProjectId = 0;
uint32_t pendingActionUsageId = 0; // the session a stop ends: the card holder's own at the tap, or a chosen other
#endif

#if defined(HAS_LVGL_DISPLAY)
bool pendingActionIsTakeover = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
// The project picker is open to switch this running session (0: the picker chooses the project of a start).
uint32_t projectSwitchUsageId = 0;
uint32_t projectSwitchResourceId = 0;
// The project it was booked to when the picker opened (also sent with the request, so the server can refuse a change
// of a session moved meanwhile), and the picked one while the choice screen is open.
uint32_t projectSwitchFromProjectId = 0;
uint32_t projectSwitchToProjectId = 0;
// What the change being sent applies to.
API::ProjectChangeMode pendingProjectChangeMode = API::ProjectChangeMode::WHOLE_SESSION;
#endif

#if defined(HAS_LVGL_DISPLAY)
// The duration the user chose for the start in progress (ATT-43), carried through form and plugin-step retries;
// 0 when the machine asks for none.
uint32_t pendingActionEstimateMinutes = 0;
// Set when the duration input answered, so the start it interrupted runs without asking again.
bool durationEstimateChosen = false;
// The start button press the duration input interrupted.
bool durationStartPending = false;
// The session the extension screen extends: 0 for the card holder's own, else the other person's usageId.
uint32_t extendUsageId = 0;
#endif

// The stop in progress ends the session although a device does not confirm it, also on its resend after the end forms.
#if defined(HAS_LVGL_DISPLAY)
bool pendingActionForce = false;
#endif

// "Is the machine OK?" and "Report a problem" (application_maintenance.cpp).
#if defined(HAS_LVGL_DISPLAY)
// The reason of the maintenance request the stop in progress carries, also on its resend after the end forms; empty:
// the machine is OK or nothing was asked.
std::string pendingActionMaintenanceReason;
// Set while the answered check re-runs the stop it interrupted, so that stop does not ask again.
bool maintenanceCheckAnswered = false;
// The resource and chosen session the open maintenance screens belong to.
uint32_t maintenanceResourceId = 0;
uint32_t maintenanceStopUsageId = 0;
// The last reason a card holder confirmed, offered again on the reason screen for the same user and resource until it
// was filed or discarded, so a failed send or a refused stop does not cost the typing.
std::string maintenanceReasonDraft;
std::string maintenanceReasonDraftUser;
uint32_t maintenanceReasonDraftResourceId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool hasPendingFormRequest = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool formFlowSubmitted = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool hasPendingServerFormFlow = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t pendingFormRequestResourceId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
API::ResourceUsageFormActionType pendingFormRequestAction =
        API::ResourceUsageFormActionType::UNKNOWN;
#endif

#if defined(HAS_LVGL_DISPLAY)
volatile bool pendingFormFieldsReady = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
volatile bool pendingFormPageResultReady = false;
#endif

#if defined(HAS_LVGL_DISPLAY)
API::ResourceUsageFormRequest pendingFormRequest;
#endif

#if defined(HAS_LVGL_DISPLAY)
API::ResourceUsageFormFieldsPage pendingFormFields;
#endif

#if defined(HAS_LVGL_DISPLAY)
API::ResourceUsageFormPageResult pendingFormPageResult;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint8_t formCursorFormIdx = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t formCursorOffset = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
struct FormPageCacheEntry {
      bool valid = false;
      uint32_t formId = 0;
      uint32_t offset = 0;
      uint32_t lru = 0;
      API::ResourceUsageFormFieldsPage page;
    };
#endif

#if defined(HAS_LVGL_DISPLAY)
static constexpr uint8_t FORM_PAGE_CACHE_SIZE = 4;
#endif

#if defined(HAS_LVGL_DISPLAY)
FormPageCacheEntry formPageCache[FORM_PAGE_CACHE_SIZE];
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t formCacheTick = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
bool awaitingFieldRender = false;
#endif

// The open page is an image field: its count is re-requested while the user adds photos on the phone (ATT-879).
// One request at a time: the next waits for the answer, or for FORM_IMAGE_POLL_TIMEOUT_MS if the answer was lost.
#if defined(HAS_LVGL_DISPLAY)
static constexpr uint32_t FORM_IMAGE_POLL_MS = 3000;
static constexpr uint32_t FORM_IMAGE_POLL_TIMEOUT_MS = 15000;
bool formImagePolling = false;
uint32_t formImagePollAt = 0;
bool formImagePollInFlight = false;
uint32_t formImagePollSentAt = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t usageStatsResourceId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t usageStatsUsageId = 0;
#endif

#if defined(HAS_LVGL_DISPLAY)
uint32_t usageStatsRequestedAt = 0;
#endif

// Plugin steps (ATT-1187). A pre-start step keeps the START's pending action and sign-in-timeout pause;
// the post-stop question (requestId 0) lives over the session summary.
#if defined(HAS_LVGL_DISPLAY)
bool uiStepOpen = false;
bool uiStepPostStop = false;
ui::StepRequest uiStep;
// Last step this reader showed; a server retry of the same step must not reopen it.
std::string lastUiStepId;
#endif

// Plugin screens and buttons (ATT-1572).
#if defined(HAS_LVGL_DISPLAY)
ui::ScreenFlow pluginFlow;
// A page that waits for the resource page to be freed, because the LVGL pool does not hold both.
ui::ScreenRecord *deferredPluginScreen = nullptr;
#endif

// Lite card-confirm: a second short tap by the same user confirms (no screen, LED ring drains).
#if defined(HAS_WS2812_LED) && !defined(HAS_LVGL_DISPLAY)
LiteStep liteStep;
#endif
};
