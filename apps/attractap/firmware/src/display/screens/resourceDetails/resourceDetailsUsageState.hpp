#pragma once
#include "../../../api/api.hpp"
#include <lvgl.h>

struct ResourceDetailsUsageState
{
protected:
    // An older answer is not shown any more.
    static constexpr uint32_t UsageStatsFreshMs = 25000;
    lv_obj_t *usageStatsContainer = nullptr;
    lv_obj_t *meterValue = nullptr;
    lv_obj_t *operatingValue = nullptr;
    API::UsageStats usageStats{};
    bool usageStatsValid = false;
    uint32_t usageStatsReceivedAt = 0;
};
