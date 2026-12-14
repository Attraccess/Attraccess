#pragma once

#include <functional>
#include <vector>

#include "../../api/api.hpp"
#include "../i18n.hpp"

// The line under the sign-out bar of the resource list and details: the card holder's own sessions on machines that
// are not attached to this reader. It takes no space without one. A tap opens the page that lists and stops them.
class SessionsElsewhereNotice
{
public:
    void create(lv_obj_t *parent, std::function<void()> onOpen);
    // Soonest stop first, as the server sends them; `total` counts those beyond the listed ones too.
    void set(const std::vector<API::SessionElsewhere> &sessions, uint16_t total);
    // Only while the soonest of them is about to stop, for the page of one resource.
    void showOnlyWhenDue() { onlyWhenDue = true; }
    void update();
    void detach() { root = playIcon = warnIcon = text = more = chevron = nullptr; }

private:
    lv_obj_t *root = nullptr, *playIcon = nullptr, *warnIcon = nullptr, *text = nullptr, *more = nullptr, *chevron = nullptr;
    std::function<void()> open;
    std::vector<API::SessionElsewhere> sessions;
    uint16_t total = 0;
    bool onlyWhenDue = false;
    uint32_t shownMinutes = UINT32_MAX;

    void render();
};
