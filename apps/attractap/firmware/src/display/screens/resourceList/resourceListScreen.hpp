#pragma once

#include "../IScreen.hpp"
#include "../../../api/api.hpp"
#include "../../shared/sessionHeader.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../../shared/buttonError.hpp"
#include "../../shared/sessionsElsewhereNotice.hpp"
#include <map>
#include "resourceListAction.hpp"
#include <functional>

class ResourceListScreen : public IScreen {
public:
    void init() override;
    void onScreenLeave() override;
    void loop() override;
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "ResourceListScreen"; }
    void destroy() override;
    void setResourceList(const API::ResourceList &resources);
    // `username` is the identity (compared with the list); `displayName` is what the header shows and falls back to it.
    void setAuthenticatedUser(const std::string &username, const std::string &displayName = "");
    // The signed-out header shows the wall clock (once the time is known): no second clock elsewhere.
    bool showsClockHeader() const { return clockHeader && username.empty(); }
    void setResourceSelectionCallback(std::function<void(const API::ResourceBrief &)> callback) { selectionCallback = std::move(callback); }
    void setActionCallback(std::function<void(const API::ResourceBrief &, ResourceListAction)> callback) { actionCallback = std::move(callback); }
    // The notice line of the card holder's sessions on other machines was tapped.
    void setSessionsElsewhereCallback(std::function<void()> callback) { sessionsElsewhereCallback = std::move(callback); }
    void setLogoutCallback(std::function<void()> callback) { logoutCallback = std::move(callback); }
    void setBalanceCallback(std::function<void()> callback) { balanceCallback = std::move(callback); }
    void setSessionTimeoutTime(uint32_t deadline) { sessionHeader.setDeadline(deadline); }
    void setSessionTimeoutPaused(bool paused) { sessionHeader.setPaused(paused); }
    void extendSessionTimeoutBy(uint32_t delta) { sessionHeader.extend(delta); }
    void showActionProgress(const FirmwareI18n::Text &title, const FirmwareI18n::Text &resource = {});
    void hideActionProgress();
    // Shows `text` in place on the action button of the resource's row; false when the row has none.
    bool showActionError(uint32_t resourceId, const FirmwareI18n::Text &text);
    // Patches the plugin status line of the rows whose contribution changed (needs lv_lock()).
    void refreshUiSlots();
private:
    lv_obj_t *screen = nullptr, *logo = nullptr, *loginContainer = nullptr, *resourceContainer = nullptr, *footer = nullptr;
    lv_obj_t *clockHeader = nullptr, *clockTime = nullptr, *clockWeekday = nullptr, *clockDate = nullptr;
    int64_t shownClockMinute = -2;
    uint32_t shownPictures = 0;
    SessionHeader sessionHeader;
    SessionsElsewhereNotice sessionsElsewhere;
    ActionOverlay overlay;
    API::ResourceList cachedResourceList{};
    std::string username;
    std::string displayName;
    FirmwareI18n::Text actionTitle, actionResource;
    ButtonError rowError;
    struct ActionButton { lv_obj_t *button; ResourceListAction action; };
    std::map<uint32_t, ActionButton> actionButtons;
    uint32_t errorResourceId = 0;
    ResourceListAction errorAction = ResourceListAction::None;
    FirmwareI18n::Text errorText;
    uint32_t errorUntil = 0;
    bool busy = false;
    std::function<void(const API::ResourceBrief &)> selectionCallback;
    std::function<void(const API::ResourceBrief &, ResourceListAction)> actionCallback;
    std::function<void()> logoutCallback, balanceCallback, sessionsElsewhereCallback;
    void showPrice(lv_obj_t *button, lv_obj_t *caption, const API::ResourceBrief &resource);
    // Plugin status line per row (resourceList.row.status); the description label stays underneath.
    struct RowStatus { uint32_t id = 0; lv_obj_t *details = nullptr, *description = nullptr, *plugin = nullptr; bool core = true; uint32_t stamp = 0; };
    RowStatus rowStatus[API::MAX_RESOURCES];
    uint16_t rowStatusCount = 0;
    void patchRowStatus(RowStatus &row);
    // Machines with a running session: their status line changes by itself once the stop is near
    // (resourceListStopLine.cpp). `minutes` is what the line says, 0 while no stop is near.
    struct StopLine { uint16_t index = 0; lv_obj_t *details = nullptr, *description = nullptr; uint32_t minutes = 0; };
    std::vector<StopLine> stopLines;
    void showStopLine(StopLine &line);
    void updateStopLines();
    void showSessionsElsewhere();
    void renderRows();
    bool applyActionError();
    void createClockHeader();
    void updateClockHeader();
    void refreshMaintenanceLines();
    void addResourceListItem(const API::ResourceBrief &resource, uint16_t index);
    // The thumbnail of each row (ATT-1574) and the picture it shows (the default picture where it has none), so a
    // picture that arrives or goes replaces only that object, inside its tappable holder.
    struct RowThumb { uint16_t index = 0; lv_obj_t *object = nullptr; const lv_image_dsc_t *shown = nullptr; };
    RowThumb rowThumbs[API::MAX_RESOURCES];
    uint16_t rowThumbCount = 0;
    void refreshThumbs();
    lv_obj_t *createThumbHolder(lv_obj_t *row, uint32_t resourceId);
    void addClick(lv_obj_t *object, uint32_t resourceId, bool action);
    struct EventData { ResourceListScreen *self; uint32_t id; bool action; };
    static void onClicked(lv_event_t *event);
};
