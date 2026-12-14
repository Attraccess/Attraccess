#pragma once

#include "resourceDetailsTypes.hpp"

#include <functional>
#include <memory>
#include <string>
#include <utility>
#include <vector>

#include "../IScreen.hpp"
#include "../../../api/api.hpp"
#include "../../../logger/logger.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../../shared/buttonError.hpp"
#include "../../shared/pageButton.hpp"
#include "../../shared/pageCard.hpp"
#include "../../shared/sessionHeader.hpp"
#include "../../shared/sessionsElsewhereNotice.hpp"
#include "../../theme.hpp"
#include "../../ui/ui_plugin_tap.hpp"
#include "../../ui/ui_record.hpp"

// The page of one resource. Every state of it has the same four places (ATT-1581): the name with one status line, one
// card, tiles in two columns, and the main action at the bottom. Only the card and the tiles scroll.
//
// What it shows follows from the data alone: the setters keep it and call refresh(), which brings all four places up
// to date and changes only what is different.
class ResourceDetailsScreen : public ResourceDetailsTypes, public IScreen
{
public:
    ResourceDetailsScreen() : logger("ResourceDetailsScreen") {}
    void init() override;
    void onScreenLeave() override;
    void loop() override;
    lv_obj_t *getScreen() override { return this->screen; }
    std::string getName() override { return "ResourceDetailsScreen"; }
    void destroy() override;

    void setResourceAndUsageDetails(const API::ResourceBrief &resource);
    void setUsageStats(const API::UsageStats &stats);
    void setUserDetails(UserDetails userDetails);
    void setSessionTimeoutTime(uint32_t value) { sessionHeader.setDeadline(value); }
    void setSessionTimeoutPaused(bool value) { sessionHeader.setPaused(value); }
    void extendSessionTimeoutBy(uint32_t ms) { sessionHeader.extend(ms); }

    void setButtonClickCallback(std::function<void(ButtonClickEventData)> callback) { this->buttonClickCallback = std::move(callback); }
    // The project tile opens the project page, which the application routes.
    void setOpenProjectsCallback(std::function<void()> callback) { this->openProjectsCallback = std::move(callback); }
    void setSelectedProject(uint32_t projectId, const char *projectName);
    // "Extend" of a running session with an automatic end opens the extension screen (ATT-43). Its argument names the
    // session like a force-stop: 0 for the card holder's own, else the other person's usageId.
    void setOpenExtendCallback(std::function<void(uint32_t)> callback) { this->openExtendCallback = std::move(callback); }

    // Balance, price and running cost (resourceDetailsBilling.cpp).
    struct BillingCallbacks { std::function<void()> onOpenBalance, onOpenPrices, onOpenCost; };
    void setBillingCallbacks(BillingCallbacks callbacks) { this->billingCallbacks = std::move(callbacks); }
    // The cost of the card holder's own session here, nullptr without one; `fresh`: recent enough to show.
    const API::SessionCost *sessionCost(bool &fresh) const;
    // The own session's first answer is still out, for a machine that costs something.
    bool costPending() const;
    uint32_t usageStatsTime() const { return this->usageStatsReceivedAt; }
    // The person signed out: their price, cost and currency go.
    void forgetBilling();
    // Meters and operating time of the own session, nullptr without any; `fresh` as above.
    const API::UsageStats *sessionConsumption(bool &fresh) const;

    // A failure of an action that has no button here (the extension) must not appear on the last button used.
    void forgetLastAction() { this->lastActionType = BUTTON_CLICK_TYPE_BACK; this->dropActionError(); }

    // The card holder's own sessions on other machines: here only while one of them is about to stop. The line under
    // the header opens their page.
    void setSessionsElsewhere(const std::vector<API::SessionElsewhere> &sessions, uint16_t total) { this->sessionsElsewhere.set(sessions, total); }
    void setSessionsElsewhereCallback(std::function<void()> callback) { this->openSessionsElsewhereCallback = std::move(callback); }

    // The gear beside the resource name; `count` is its amber number (0: none).
    void setManageButton(bool shown, uint32_t count);
    // The faults of the resource, one by one. Until they are here the card shows the reason from the list.
    void setFaults(uint32_t resourceId, std::vector<API::ResourceFault> faults);
    // The name is longer than its line: the page behind it shows all of it.
    bool nameIsShortened() const { return this->nameShortened; }

    // UI helpers for async actions
    void showActionProgress(const FirmwareI18n::Text &text);
    void hideActionProgress();
    // Shows `text` in place on the button that started the failed action (start, stop, a door or a flow button); false
    // when that button is not on screen. While the status refresh that follows a failure covers the screen the error
    // waits, and its 4 s start once it is visible. It survives refreshes, and is dropped when the button now means
    // something else (start became "Take over", a stop now ends another user's session) or the screen is left.
    // `onSwitchButtonGone` is for a refused project switch: it runs when "Change project" disappears before the
    // refreshed row has kept it, so the reason was never readable.
    bool showActionError(const FirmwareI18n::Text &text, std::function<void()> onSwitchButtonGone = nullptr);
    // The refreshed row is on screen: an error still on its button has been shown there.
    void keepActionErrorOnItsButton() { this->switchButtonGoneCallback = nullptr; }

    // Brings everything from plugins up to date with the slot cache. Needs lv_lock(). The containers of the header,
    // body and session slots are only built again when the slots of this resource, or the block's visibility, changed.
    // `defer` builds one plugin contribution per lv_async_call, so a full screen entry never holds the LVGL lock
    // for long (measured: 8 nodes ~15 ms, a full set of slots > 25 ms).
    void refreshUiSlots(bool defer = false);
    void invalidateUiSlots() { this->uiBuilt = false; } // the next refreshUiSlots() rebuilds (self-test timing)
    uint32_t uiBuildMaxStepUs = 0;
    void buildUiSlotStep(uint32_t generation, uint8_t slotIndex, uint16_t item); // async chain, see refreshUiSlots

    // A tap on a plugin button; returns whether it was sent. The button looks busy until releasePluginActions().
    void setPluginActionCallback(std::function<bool(const ui::PluginTap &)> callback) { this->pluginActionCallback = std::move(callback); }
    void releasePluginActions();

private:
    using Text = FirmwareI18n::Text;
    using Message = FirmwareI18n::Message;

    // What the signed-in person may do here now (resourceDetailsAccess.cpp).
    struct Access
    {
        bool door = false, multi = false;
        bool maintenance = false, fault = false;
        bool blocked() const { return maintenance || fault; }
        bool owns = false;        // a session of their own runs here
        bool usedByOther = false; // a one-person machine with somebody else's session
        bool start = false, takeOver = false, stop = false, stopOther = false;
        bool doorButtons = false;
        // The introduction is missing. Who may start all the same keeps the hint on the card.
        bool needsIntroduction = false;
        bool mayRequestIntroduction = false, requestedIntroduction = false;
        bool extend = false;
        bool billed = false; // the person gets prices on this machine
        bool hasMainAction() const { return start || takeOver || stop || stopOther || doorButtons || mayRequestIntroduction; }
        bool requestIsMainAction() const { return mayRequestIntroduction && !(start || takeOver || stop || stopOther || doorButtons); }
    };
    Access access;
    Access currentAccess() const;
    bool ownsActiveUsage() const;
    bool managesForeignSession() const;

    void refresh();
    uint32_t refreshedAt = 0;

    // The name, the status line and the gear (resourceDetailsName.cpp, resourceDetailsStatus.cpp).
    struct Status { Text text; lv_color_t color; bool showsPluginText = false; };
    lv_obj_t *nameColumn = nullptr, *resourceName = nullptr, *statusDot = nullptr, *statusLabel = nullptr;
    lv_obj_t *manageButton = nullptr, *manageCountBadge = nullptr;
    bool manageShown = false, nameShortened = false;
    uint32_t manageCount = 0;
    std::string shownName, shownStatus;
    void createNameRow();
    void refreshNameRow();
    Status currentStatus() const;
    Status ownSessionStatus() const;
    Status foreignSessionStatus() const;
    Status maintenanceStatus() const;
    bool statusFits(const Text &text) const;
    int32_t statusWidth() const;
    // Text of the first plugin that has something for this place; empty without one.
    struct PluginText
    {
        std::string text{}, owner{};
        ui::Tone tone = ui::Tone::None;
        // "frei bis 14:00" as a line of its own.
        std::string capitalized() const;
    };
    PluginText pluginText(ui::SlotId slot) const;

    // The card (resourceDetailsCard.cpp).
    PageCard card;
    button_click_type_t cardOpens = BUTTON_CLICK_TYPE_BACK; // BACK: nothing
    bool cardShowsPrice = false, cardShowsCost = false;
    void refreshCard();
    PageCard::Face currentCard();
    PageCard::Face blockedCard() const;
    PageCard::Face sessionCard();
    PageCard::Face introductionCard() const;
    PageCard::Face priceCard();
    Text elapsedTime() const;
    Text automaticStop(uint32_t remaining) const;
    Text consumptionSummary() const;
    Text priceText(const lv_font_t *font, int32_t width) const;
    struct Cost { Text text; lv_color_t color; };
    // False when there is nothing to say about the cost of the own session.
    bool currentCost(Cost &cost) const;
    static void onCardClick(lv_event_t *e);

    // Tiles and main buttons (resourceDetailsButtons.cpp lists them, resourceDetailsItems.cpp draws them).
    struct Item
    {
        std::string key{}; // what a tap does: a button keeps its object as long as it does the same
        button_click_type_t type = BUTTON_CLICK_TYPE_BACK;
        std::string flowId{};
        // A plugin's button, or (without a node) what its contribution shows besides buttons.
        uint32_t stamp = 0;
        int node = -1;
        PageButton::Face face{};
        bool isContent() const { return type == BUTTON_CLICK_TYPE_PLUGIN && node < 0; }
    };
    struct ShownItem
    {
        ResourceDetailsScreen *screen;
        Item item;
        PageButton button;
        lv_obj_t *object = nullptr;
        bool busy = false;
    };
    using ShownItems = std::vector<std::unique_ptr<ShownItem>>;
    lv_obj_t *body = nullptr; // the scrolling part: card, plugin texts, tiles
    lv_obj_t *tileGrid = nullptr, *mainRow = nullptr;
    ShownItems tiles, mainButtons;
    std::vector<Item> currentTiles() const;
    std::vector<Item> currentMainButtons() const;
    void addPluginTiles(std::vector<Item> &items) const;
    void addSessionTiles(std::vector<Item> &items) const;
    // Draws `items` in `parent` and returns whether buttons came, went or moved.
    bool syncItems(lv_obj_t *parent, ShownItems &shown, const std::vector<Item> &items, bool main);
    std::unique_ptr<ShownItem> createItem(lv_obj_t *parent, const Item &item, bool main);
    // A finger on the page when its buttons change must not press what comes to lie under it.
    void dropRunningTouch();
    static void onItemClick(lv_event_t *e);
    void press(const Item &item);
    void pressHost(button_click_type_t type, const std::string &flowId = {});
    void pressPlugin(const Item &item);
    ShownItem *findItem(button_click_type_t type, const std::string &flowId) const;

    // Texts of plugins below the card (resourceDetailsUiSlots.cpp).
    enum class UiSlotKind { Header, Body, Session };
    void createUiSlotContainer(UiSlotKind kind);
    uint32_t uiBuildGeneration = 0;
    bool uiBuilt = false; // what the containers show: slot cache stamp, resource and session visibility
    bool uiBuiltActive = false;
    uint32_t uiBuiltId = 0, uiBuiltStamp = 0;
    lv_obj_t *uiSlotHeader = nullptr, *uiSlotBody = nullptr, *uiSlotSession = nullptr;
    std::function<bool(const ui::PluginTap &)> pluginActionCallback;

    // The picture of the resource behind header and name (ATT-1574): resourceDetailsBanner.cpp.
    static constexpr size_t ShadeCount = 3;
    lv_obj_t *banner = nullptr, *bannerShades[ShadeCount] = {};
    uint32_t shownPictures = 0;
    void createBanner();
    void askForPictures();
    void refreshBanner();
    void refreshBannerIfChanged();

    Logger logger;
    lv_obj_t *screen = nullptr;
    SessionHeader sessionHeader;
    SessionsElsewhereNotice sessionsElsewhere;
    std::function<void()> openSessionsElsewhereCallback;
    void createHeader();
    void refreshHeader();

    API::ResourceBrief resourceCache{};
    bool resourceCacheValid = false;
    UserDetails userDetailsCache{};
    bool userDetailsInitialized = false;
    uint32_t faultsResourceId = 0;
    std::vector<API::ResourceFault> faults;
    // The project chosen for the next session; the project page is its own screen.
    uint32_t selectedProjectId = 0;
    std::string selectedProjectName;

    // An older answer is not shown any more.
    static constexpr uint32_t UsageStatsFreshMs = 25000;
    API::UsageStats usageStats{};
    bool usageStatsValid = false;
    uint32_t usageStatsReceivedAt = 0;
    uint32_t billingUsageId = 0; // the own session the cost counts for, and since when
    uint32_t billingUsageSince = 0;
    void trackBilledSession();

    std::function<void(ButtonClickEventData)> buttonClickCallback;
    std::function<void()> openProjectsCallback;
    std::function<void(uint32_t)> openExtendCallback;
    BillingCallbacks billingCallbacks;

    // Progress and failures of the last action (resourceDetailsActionFeedback.cpp).
    ActionOverlay actionOverlay;
    Text actionTitle;
    bool actionInProgress = false;
    // The button that started the last action, by role: it outlives refreshes that rebuild buttons.
    button_click_type_t lastActionType = BUTTON_CLICK_TYPE_BACK;
    std::string lastActionFlowId, lastActionRole;
    // The failure shown, or waiting to be shown, on that button.
    ButtonError actionError;
    bool actionErrorPending = false;
    Text actionErrorText;
    uint32_t actionErrorDeadline = 0; // 0 until the error is visible
    std::function<void()> switchButtonGoneCallback;
    std::string roleOf(button_click_type_t type) const;
    void applyActionError();
    void dropActionError();
};
