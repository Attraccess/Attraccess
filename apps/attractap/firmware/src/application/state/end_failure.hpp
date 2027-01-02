#pragma once
#include "manage.hpp"

// A session end that a device of the machine did not carry out (ATT-1760), while its screen is open.
struct ApplicationEndFailureState : protected ApplicationManageState
{
protected:
#if defined(HAS_LVGL_DISPLAY)
struct EndFailure
{
    bool open = false;
    uint32_t resourceId = 0;
    uint32_t usageId = 0; // the session that still runs
    std::string maintenanceReason; // the answer to "Is the machine OK?", sent again with every try
    bool returnToList = false;
    API::DeviceFailure failure;
    // The message to the manager that is on its way; 0: none.
    uint32_t contactRequestId = 0;
    uint32_t contactSentAt = 0;
};
EndFailure endFailure;
#endif
};
