#pragma once

#include <functional>
#include <string>

#include "../IScreen.hpp"
#include "../../shared/billingText.hpp"
#include "../../shared/sessionHeader.hpp"

// The price page of a machine and the page that explains the running cost (ATT-1570): a table, its total and notes.
// Both open from the line on the resource details; Back returns there.
class BillingTableScreen : public IScreen
{
public:
    struct Callbacks
    {
        std::function<void()> onBack;
        std::function<void()> onLogout;
        std::function<void()> onBalance;
        std::function<void()> onRetry;
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override { sessionHeader.update(); }
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "BillingTableScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void setCallbacks(Callbacks value) { callbacks = std::move(value); }
    void setUser(const std::string &name) { sessionHeader.setUser(name); }
    void setCurrency(const std::string &code) { sessionHeader.setCurrency(code); }
    void setSessionDeadline(uint32_t deadline) { sessionHeader.setDeadline(deadline); }

    // Keeps the scroll position: the cost page refreshes while somebody reads it.
    void showTable(BillingText::Table value);
    void clear() { showTable({}); }

private:
    BillingText::Table table;
    Callbacks callbacks;
    SessionHeader sessionHeader;
    lv_obj_t *screen = nullptr;
    lv_obj_t *title = nullptr;
    lv_obj_t *resourceName = nullptr;
    lv_obj_t *content = nullptr;

    void build();
    void addRow(lv_obj_t *panel, const BillingText::Row &row, const lv_font_t *font, lv_color_t valueColor);
};
