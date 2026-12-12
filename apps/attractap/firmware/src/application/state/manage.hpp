#pragma once
#include "forms.hpp"

// "Manage" at the reader (ATT-1567): its requests and what they are about.
struct ApplicationManageState : protected ApplicationFormsState
{
protected:
#if defined(HAS_LVGL_DISPLAY)
// Without an answer for this long a request counts as failed. Repeating it is safe: the server answers a repetition of
// the same person's finished action with success.
static constexpr uint32_t MANAGE_REQUEST_TIMEOUT_MS = 20000;

// The one request a screen waits for; id 0: none. `onAnswer` gets an answer with the error REQUEST_FAILED on a timeout.
struct ManageRequest
{
    uint32_t id = 0;
    uint32_t sentAt = 0;
    std::function<void(const API::MaintenanceAnswer &)> onAnswer;
};
ManageRequest manageRequest;

// The tiles show ages, which change without a new list.
uint32_t manageTilesRefreshedAt = 0;
#endif
};
