#pragma once

#include "../sessionPage/sessionPage.hpp"

// The card holder's own sessions on machines that are not attached to this reader: what runs, when it stops by
// itself, and a button that ends it from here.
class SessionsElsewhereScreen : public SessionPage
{
public:
    std::string getName() override { return "SessionsElsewhereScreen"; }
    // Soonest stop first, as the server sends them; `total` also counts those beyond the listed ones.
    void setSessions(const std::vector<API::SessionElsewhere> &sessions, uint16_t total);
    void setStopCallback(std::function<void(uint32_t usageId)> callback) { onStop = std::move(callback); }
    void destroy() override;

protected:
    void buildTop(lv_obj_t *parent) override;
    void buildRows() override;
    void refreshRows() override;
    void onAction(uint32_t usageId, Action action) override;

private:
    std::vector<API::SessionElsewhere> sessions;
    std::vector<lv_obj_t *> lines; // the second line of each row, in the order of `sessions`
    uint16_t total = 0;
    std::function<void(uint32_t)> onStop;
};
