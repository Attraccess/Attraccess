#pragma once

#include "../sessionPage/sessionPage.hpp"

// The sessions other people run on one shared machine, for somebody who may extend and end them: one row per person,
// the soonest automatic stop first.
class OtherSessionsScreen : public SessionPage
{
public:
    std::string getName() override { return "OtherSessionsScreen"; }
    void setSessions(const std::string &resourceName, std::vector<API::ActiveSession> sessions);
    void setCallbacks(std::function<void(uint32_t usageId)> extend, std::function<void(uint32_t usageId)> end);
    // The row says "Extended until 18:37" in green for a few seconds.
    void markExtended(uint32_t usageId);
    // A notice above the rows, for what no button can carry (a session that has already ended); it goes by itself.
    void showNotice(const FirmwareI18n::Text &text);
    // A fresh visit starts without what the last one showed.
    void reset();
    void destroy() override;

protected:
    void buildTop(lv_obj_t *parent) override;
    void buildRows() override;
    void refreshRows() override;
    void onAction(uint32_t usageId, Action action) override;

private:
    struct Row
    {
        lv_obj_t *line;
        lv_obj_t *extendButton; // nullptr without an automatic stop
    };

    std::string resourceName;
    std::vector<API::ActiveSession> sessions;
    std::vector<Row> rows; // in the order of `sessions`
    std::function<void(uint32_t)> onExtend, onEnd;
    uint32_t extendedUsageId = 0, extendedAt = 0;
    lv_obj_t *resourceLabel = nullptr, *notice = nullptr, *noticeLabel = nullptr;
    FirmwareI18n::Text noticeText;
    uint32_t noticeShownAt = 0;

    void refreshNotice();
    void showDeadline(const Row &row, const API::ActiveSession &session, uint32_t nowMs);
};
