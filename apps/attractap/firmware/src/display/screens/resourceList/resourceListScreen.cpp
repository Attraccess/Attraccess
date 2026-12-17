#include "display/i18n.hpp"
#include "resourceListScreen.hpp"
#include "../../shared/screenChrome.hpp"
#include "../../ui/ui_builder.hpp"
#include "../../ui/ui_slots.hpp"
#include "../../images/logo_40h.hpp"
#include "../../images/lockscreen_background_image.hpp"
#include "../../shared/maintenanceText.hpp"
#include "../../shared/wallClockText.hpp"
#include "../../shared/sessionOccupancy.hpp"
#include "../../shared/billingText.hpp"
#include "../../shared/resourcePicture.hpp"

namespace {
lv_obj_t *text(lv_obj_t *parent, const FirmwareI18n::Text &value, const lv_font_t *font, lv_color_t color) {
    auto *label = lv_label_create(parent);
    FirmwareI18n::setLabel(label, value);
    lv_obj_set_style_text_font(label, font, 0);
    lv_obj_set_style_text_color(label, color, 0);
    lv_obj_set_width(label, lv_pct(100));
    lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
    return label;
}

// The thumbnail of a row: the picture, or the initials on the status colour; greyed while the resource is in maintenance.
lv_obj_t *createThumb(lv_obj_t *row, const API::ResourceBrief &resource, const lv_image_dsc_t *&shown) {
    using SessionOccupancy::Level;
    const API::ResourceStatus status = API::statusOf(resource);
    const bool inMaintenance = status == API::ResourceStatus::Maintenance;
    const Level level = resource.isMultiSession() ? SessionOccupancy::level(resource) : resource.hasActiveUsage ? Level::Full : Level::Free;
    const lv_color_t color = inMaintenance ? DisplayTheme::warning()
        : status == API::ResourceStatus::OutOfOrder ? DisplayTheme::danger() : SessionOccupancy::color(level);
    shown = ResourcePicture::squarePicture(resource.id, ResourcePicture::Variant::Thumb, inMaintenance);
    auto *thumb = ResourcePicture::createSquare(row, shown, resource.name, ResourcePicture::ThumbSize, color, inMaintenance);
    lv_obj_set_flex_grow(thumb, 0);
    return thumb;
}
}

void ResourceListScreen::init() {
    if (screen) return;
    screen = lv_obj_create(nullptr);
    DisplayTheme::applyScreen(screen);
    lv_obj_set_style_bg_image_src(screen, &lockscreen_background_image, 0);
    lv_obj_set_style_pad_all(screen, 20, 0);
    // The hint line at the bottom stays above the device footer on the top layer.
    lv_obj_set_style_pad_bottom(screen, ScreenChrome::Bottom, 0);
    lv_obj_set_style_pad_row(screen, 16, 0);
    lv_obj_remove_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);
    logo = lv_image_create(screen);
    lv_image_set_src(logo, &logo_40h);
    lv_obj_set_size(logo, lv_pct(100), 46);
    createClockHeader();
    // Cached screens may return without any resource or user changes. Refresh
    // at activation, before LVGL renders, rather than waiting for loop().
    lv_obj_add_event_cb(screen, [](lv_event_t *event) {
        static_cast<ResourceListScreen *>(lv_event_get_user_data(event))->updateClockHeader();
    }, LV_EVENT_SCREEN_LOAD_START, this);
    loginContainer = sessionHeader.create(screen, [this] {
        if (!busy && logoutCallback) logoutCallback();
    }, {}, [this] {
        if (!busy && balanceCallback) balanceCallback();
    });
    sessionHeader.setUser(displayName.empty() ? username : displayName);
    sessionsElsewhere.create(screen, [this] {
        if (!busy && sessionsElsewhereCallback) sessionsElsewhereCallback();
    });
    resourceContainer = lv_obj_create(screen);
    lv_obj_remove_style_all(resourceContainer);
    lv_obj_set_size(resourceContainer, lv_pct(100), 0);
    lv_obj_set_flex_grow(resourceContainer, 1);
    lv_obj_set_flex_flow(resourceContainer, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(resourceContainer, 10, 0);
    lv_obj_set_scroll_dir(resourceContainer, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(resourceContainer, LV_SCROLLBAR_MODE_AUTO);
    footer = text(screen, FirmwareI18n::Text(), &attractap_font_montserrat_latin1_14, DisplayTheme::muted());
    lv_obj_set_height(footer, 18);
    renderRows();
    if (busy) overlay.show(screen, actionTitle, actionResource);
    // Back from a screen shown over the list (status, forms, ...) while a request is still
    // pending: the input stays blocked, so the progress shows again.
    lv_obj_add_event_cb(screen, [](lv_event_t *event) {
        auto *self = static_cast<ResourceListScreen *>(lv_event_get_user_data(event));
        if (self->busy) self->overlay.show(self->screen, self->actionTitle, self->actionResource);
        ResourcePicture::releaseLarge();
        // Before the first frame: a thumbnail may have been replaced or dropped while another screen was on show.
        self->refreshThumbs();
    }, LV_EVENT_SCREEN_LOAD_START, this);
    loop();
}

void ResourceListScreen::setResourceList(const API::ResourceList &resources) {
    cachedResourceList = resources;
    renderRows();
}

void ResourceListScreen::setAuthenticatedUser(const std::string &value, const std::string &shownName) {
    if (username == value && displayName == shownName) return;
    username = value;
    displayName = shownName;
    sessionHeader.setUser(displayName.empty() ? username : displayName);
    renderRows();
    loop();
}

void ResourceListScreen::renderRows() {
    if (!screen) return;
    lv_obj_set_flag(loginContainer, LV_OBJ_FLAG_HIDDEN, username.empty());
    // Balance and prices only with a list made for the signed-in person.
    sessionHeader.setCurrency(!username.empty() && username == cachedResourceList.authenticatedUsername ? cachedResourceList.billingCurrency : "");
    showSessionsElsewhere();
    shownClockMinute = -2;
    updateClockHeader();
    const auto scroll = lv_obj_get_scroll_y(resourceContainer);
    rowStatusCount = 0;
    rowThumbCount = 0;
    shownPictures = ResourcePicture::generation();
    lv_obj_clean(resourceContainer);
    actionButtons.clear();
    stopLines.clear();
    for (uint16_t i = 0; i < cachedResourceList.count; ++i) addResourceListItem(cachedResourceList.items[i], i);
    lv_obj_update_layout(resourceContainer);
    lv_obj_scroll_to_y(resourceContainer, scroll, LV_ANIM_OFF);
    applyActionError();
}

void ResourceListScreen::addResourceListItem(const API::ResourceBrief &resource, uint16_t index) {
    const bool signedIn = !username.empty();
    auto *row = lv_obj_create(resourceContainer);
    lv_obj_remove_style_all(row);
    lv_obj_set_size(row, lv_pct(100), 72);
    lv_obj_set_style_radius(row, DisplayTheme::Radius, 0);
    lv_obj_set_style_clip_corner(row, true, 0);
    lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
    if (rowThumbCount < API::MAX_RESOURCES) {
        RowThumb &thumb = rowThumbs[rowThumbCount++];
        thumb.index = index;
        thumb.object = createThumb(createThumbHolder(row, resource.id), resource, thumb.shown);
    }
    auto makeButton = [&](bool action, lv_color_t color) {
        auto *button = lv_button_create(row);
        DisplayTheme::button(button, color, DisplayTheme::text());
        lv_obj_set_style_radius(button, 0, 0);
        lv_obj_set_style_pad_all(button, 12, 0);
        lv_obj_set_style_border_width(button, 0, 0);
        lv_obj_set_size(button, 0, lv_pct(100));
        // The picture takes 72 px of the row; the rest is shared 5:4 between the details (name and status line) and
        // the action, so both are narrower than without the picture.
        lv_obj_set_flex_grow(button, action ? 4 : 5);
        addClick(button, resource.id, action);
        return button;
    };
    auto *details = makeButton(false, DisplayTheme::surfaceSecondary());
    auto *name = text(details, FirmwareI18n::Text::literal(resource.name) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */, &attractap_font_montserrat_latin1_20, DisplayTheme::text());
    lv_obj_set_height(name, 26);
    lv_obj_align(name, LV_ALIGN_TOP_LEFT, 0, 0);
    FirmwareI18n::Text status = FirmwareI18n::Text::literal(resource.description) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;
    bool openReports = false;
    const bool multi = resource.isMultiSession();
    const bool accessMatches = username == cachedResourceList.authenticatedUsername;
    const bool ownsUsage = signedIn && resource.isOwnedBy(username, accessMatches && resource.accessKnown);
    // The server's one status rule (maintenance > out of order > in use > free), as the web badges and SCADA show it.
    const API::ResourceStatus coreStatus = API::statusOf(resource);
    const bool blocked = coreStatus == API::ResourceStatus::Maintenance || coreStatus == API::ResourceStatus::OutOfOrder;
    const auto occupancy = multi && !blocked ? SessionOccupancy::caption(resource, ownsUsage) : FirmwareI18n::Text();
    if (coreStatus == API::ResourceStatus::Maintenance) status = resource.maintenance.count
        ? MaintenanceText::statusLine(resource.maintenance, signedIn)
        : FirmwareI18n::Text(FirmwareI18n::Message::UnderMaintenance);
    else if (coreStatus == API::ResourceStatus::OutOfOrder) status = FirmwareI18n::Message::OutOfOrder;
    else if (!occupancy.empty()) status = occupancy;
    else if (!multi && resource.hasActiveUsage) status = ownsUsage
        ? FirmwareI18n::Text(FirmwareI18n::Message::InUseByYou)
        : FirmwareI18n::Text::format(FirmwareI18n::Message::InUseBy, {FirmwareI18n::Text::literal(resource.activeUser) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */});
    else if (signedIn && resource.accessKnown && !resource.hasIntroduction && !resource.requiresSupervisor && !resource.isIntroducer && !resource.canManageResource) status = FirmwareI18n::Message::IntroductionRequired;
    // Only for somebody who may handle them (ATT-1567); they take the place of the description or "Available".
    else if (signedIn && accessMatches && resource.maintenanceManagement.licensed && resource.maintenanceManagement.openReports > 0) {
        status = MaintenanceText::reportCount(resource.maintenanceManagement.openReports);
        openReports = true;
    }
    else if (status.empty()) status = FirmwareI18n::Message::Available;
    auto *description = text(details, status, &attractap_font_montserrat_latin1_14, openReports ? DisplayTheme::warning() : DisplayTheme::muted());
    lv_obj_set_height(description, 18);
    lv_obj_align(description, LV_ALIGN_BOTTOM_LEFT, 0, 0);
    // The users of a parallel machine, cut to whole names that fit the line. Call it once the row has its final
    // width: after the signed-out border or the signed-in action button.
    auto showUsers = [&] {
        // Maintenance and out of order keep the line: they win over who is using the machine.
        if (!multi || blocked || resource.activeSessions.empty()) return;
        const auto users = SessionOccupancy::usersCaption(resource.activeSessions, resource.activeSessionCount,
            resource.maxParallelSessions, ownsUsage ? resource.activeUsageId : 0, description);
        if (!users.empty()) FirmwareI18n::setLabel(description, users);
    };
    // Last, over the stripe and the users: a session that is about to stop takes the line.
    auto watchStop = [&] {
        if (blocked || resource.type != 0 || resource.activeSessions.empty()) return;
        stopLines.push_back({index, details, description, 0});
        showStopLine(stopLines.back());
    };
    if (rowStatusCount < API::MAX_RESOURCES) {
        // Core status always wins; a plugin only gets the line that would show the description or "Available".
        RowStatus &row = rowStatus[rowStatusCount++];
        row = RowStatus{resource.id, details, description, nullptr,
            openReports || resource.hasActiveUsage || coreStatus != API::ResourceStatus::Free ||
            (signedIn && resource.accessKnown && !resource.hasIntroduction && !resource.requiresSupervisor && !resource.isIntroducer && !resource.canManageResource), 0};
        patchRowStatus(row);
    }
    if (!signedIn) {
        lv_obj_set_style_border_side(details, LV_BORDER_SIDE_RIGHT, 0);
        lv_obj_set_style_border_width(details, 20, 0);
        showUsers();
        // A single-session machine in use reads like a full one.
        using SessionOccupancy::Level;
        const Level level = multi ? SessionOccupancy::level(resource) : resource.hasActiveUsage ? Level::Full : Level::Free;
        // As the web chip: maintenance in the warning color, out of order in the danger color.
        lv_obj_set_style_border_color(details,
            coreStatus == API::ResourceStatus::Maintenance ? DisplayTheme::warning()
            : coreStatus == API::ResourceStatus::OutOfOrder ? DisplayTheme::danger()
            : SessionOccupancy::color(level), 0);
        watchStop();
        return;
    }
    const auto action = accessMatches ? resourceListAction(resource, username) : ResourceListAction::None;
    FirmwareI18n::Text caption = FirmwareI18n::Message::Introduction;
    auto color = DisplayTheme::warning();
    switch (action) {
    case ResourceListAction::Start: caption = FirmwareI18n::Message::Start; color = DisplayTheme::success(); break;
    case ResourceListAction::Stop: caption = FirmwareI18n::Message::Stop; color = DisplayTheme::danger(); break;
    case ResourceListAction::OpenDoor: caption = FirmwareI18n::Message::Open; color = DisplayTheme::primary(); break;
    case ResourceListAction::Supervision: caption = FirmwareI18n::Message::Supervision; break;
    case ResourceListAction::Takeover: caption = FirmwareI18n::Message::TakeOver; break;
    default:
        if (!accessMatches || !resource.accessKnown) { caption = FirmwareI18n::Message::LoadingAlt; color = DisplayTheme::muted(); }
        else if (blocked) caption = FirmwareI18n::Message::UnavailableLocked;
        else if (multi && resource.isFull()) { caption = FirmwareI18n::Message::ResourceFull; color = DisplayTheme::muted(); }
        else if (resource.hasActiveUsage) { caption = FirmwareI18n::Message::InUseAlt; color = DisplayTheme::muted(); }
        break;
    }
    auto *primary = makeButton(true, color);
    actionButtons[resource.id] = {primary, action};
    auto *actionLabel = text(primary, caption, &attractap_font_montserrat_latin1_20, DisplayTheme::onPrimary());
    lv_obj_set_style_text_align(actionLabel, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_center(actionLabel);
    if (action == ResourceListAction::Start || action == ResourceListAction::Supervision || action == ResourceListAction::Takeover)
        showPrice(primary, actionLabel, resource);
    showUsers();
    watchStop();
    if (action == ResourceListAction::None) {
        // This half explains availability; the adjacent details half remains usable.
        lv_obj_remove_flag(primary, LV_OBJ_FLAG_CLICKABLE);
    }
}

// What a start costs, under the button's caption: one line, or two beside the picture of the resource.
void ResourceListScreen::showPrice(lv_obj_t *button, lv_obj_t *caption, const API::ResourceBrief &resource) {
    constexpr int32_t PriceInset = 4;
    if (!resource.price.known) return;
    lv_obj_set_style_pad_hor(button, PriceInset, 0);
    const lv_font_t *font = &attractap_font_montserrat_latin1_14;
    lv_obj_update_layout(button);
    auto *price = text(button, BillingText::shortPrice(resource.price, font, lv_obj_get_content_width(button), true), font, DisplayTheme::onPrimary());
    lv_obj_set_style_text_align(price, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_update_layout(price);
    const bool twoLines = lv_obj_get_height(price) >= 2 * lv_font_get_line_height(font);
    lv_obj_align(caption, LV_ALIGN_CENTER, 0, twoLines ? -18 : -10);
    lv_obj_align(price, LV_ALIGN_CENTER, 0, twoLines ? 12 : 14);
}

// `object` opens (`action` false) or acts on the resource. The data goes with the object and is freed with it.
void ResourceListScreen::addClick(lv_obj_t *object, uint32_t resourceId, bool action) {
    auto *data = new EventData{this, resourceId, action};
    lv_obj_add_event_cb(object, onClicked, LV_EVENT_CLICKED, data);
    lv_obj_add_event_cb(object, [](lv_event_t *event) {
        delete static_cast<EventData *>(lv_event_get_user_data(event));
    }, LV_EVENT_DELETE, data);
}

// The place of the picture in a row (ATT-1599): a tap on it opens the resource like a tap on its name and status.
// LVGL sends no click once a swipe that started there turned into a scroll, so the list still scrolls from there.
// It stays when refreshThumbs() swaps the picture inside, and with it a press or a scroll that started on it.
lv_obj_t *ResourceListScreen::createThumbHolder(lv_obj_t *row, uint32_t resourceId) {
    lv_obj_t *holder = lv_obj_create(row);
    lv_obj_remove_style_all(holder);
    lv_obj_set_size(holder, ResourcePicture::ThumbSize, ResourcePicture::ThumbSize);
    lv_obj_remove_flag(holder, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_grow(holder, 0);
    addClick(holder, resourceId, false);
    return holder;
}

void ResourceListScreen::onClicked(lv_event_t *event) {
    auto *data = static_cast<EventData *>(lv_event_get_user_data(event));
    auto *self = data->self;
    if (self->busy) return;
    for (uint16_t i = 0; i < self->cachedResourceList.count; ++i) {
        const auto &resource = self->cachedResourceList.items[i];
        if (resource.id != data->id) continue;
        if (!data->action) {
            if (self->selectionCallback) self->selectionCallback(resource);
        } else if (self->username == self->cachedResourceList.authenticatedUsername) {
            const auto action = resourceListAction(resource, self->username);
            // A start ends in a result with the picture of the resource: it is on its way while the action runs.
            if (action == ResourceListAction::Start) ResourcePicture::want(resource.id, ResourcePicture::Variant::Badge);
            if (action != ResourceListAction::None && self->actionCallback) self->actionCallback(resource, action);
        }
        return;
    }
}

void ResourceListScreen::showActionProgress(const FirmwareI18n::Text &title, const FirmwareI18n::Text &resource) {
    busy = true;
    // A retry (or any other action) takes an earlier failure away for good.
    errorResourceId = 0;
    rowError.clear();
    actionTitle = title.empty() ? FirmwareI18n::Text(FirmwareI18n::Message::PleaseWait) : title;
    actionResource = resource;
    overlay.show(screen, actionTitle, actionResource);
}
void ResourceListScreen::hideActionProgress() { busy = false; overlay.hide(); applyActionError(); }
bool ResourceListScreen::showActionError(uint32_t resourceId, const FirmwareI18n::Text &text) {
    const auto row = actionButtons.find(resourceId);
    if (row == actionButtons.end()) return false;
    errorResourceId = resourceId;
    errorAction = row->second.action;
    errorText = text;
    errorUntil = 0;
    applyActionError();
    return true;
}
// The error outlives a row rebuild: the refresh that follows a failed action replaces every
// row, and the failure must stay on the button until it expires. It waits while the status
// refresh covers the list, its 4 s start once it is visible, and it is dropped when the row's
// action changed meanwhile (a retry must not start what the button no longer says).
bool ResourceListScreen::applyActionError() {
    if (!errorResourceId || !screen) return false;
    const auto row = actionButtons.find(errorResourceId);
    if (row == actionButtons.end() || row->second.action != errorAction) { errorResourceId = 0; rowError.clear(); return false; }
    if (busy) return true;
    if (!errorUntil) errorUntil = millis() + ButtonError::DurationMs;
    const int32_t remaining = static_cast<int32_t>(errorUntil - millis());
    if (remaining <= 0) { errorResourceId = 0; rowError.clear(); return false; }
    if (rowError.target() != row->second.button)
        rowError.show(row->second.button, errorText, static_cast<uint32_t>(remaining), [this] { errorResourceId = 0; });
    return true;
}
// Signed out, the logo row becomes a wall clock once the time is known.
void ResourceListScreen::createClockHeader() {
    clockHeader = lv_obj_create(screen);
    lv_obj_remove_style_all(clockHeader);
    lv_obj_set_size(clockHeader, lv_pct(100), 46);
    lv_obj_remove_flag(clockHeader, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(clockHeader, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_flag(clockHeader, LV_OBJ_FLAG_HIDDEN);
    clockTime = lv_label_create(clockHeader);
    lv_obj_set_style_text_font(clockTime, &attractap_font_montserrat_digits_56, 0);
    lv_obj_set_style_text_color(clockTime, DisplayTheme::text(), 0);
    lv_obj_align(clockTime, LV_ALIGN_LEFT_MID, 0, 2);
    auto *date = lv_obj_create(clockHeader);
    lv_obj_remove_style_all(date);
    lv_obj_remove_flag(date, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(date, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(date, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
    lv_obj_align(date, LV_ALIGN_RIGHT_MID, 0, 0);
    lv_obj_set_flex_flow(date, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(date, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_END);
    clockWeekday = lv_label_create(date);
    lv_obj_set_style_text_font(clockWeekday, &attractap_font_montserrat_latin1_18, 0);
    lv_obj_set_style_text_color(clockWeekday, DisplayTheme::text(), 0);
    clockDate = lv_label_create(date);
    lv_obj_set_style_text_font(clockDate, &attractap_font_montserrat_latin1_14, 0);
    lv_obj_set_style_text_color(clockDate, DisplayTheme::muted(), 0);
}

void ResourceListScreen::updateClockHeader() {
    if (!clockHeader) return;
    const auto now = WallClock::now();
    const auto minute = WallClockText::minuteKey(now);
    if (minute == shownClockMinute) return;
    shownClockMinute = minute;
    refreshMaintenanceLines();
    const bool showClock = username.empty() && now.valid;
    lv_obj_set_flag(logo, LV_OBJ_FLAG_HIDDEN, !username.empty() || showClock);
    lv_obj_set_flag(clockHeader, LV_OBJ_FLAG_HIDDEN, !showClock);
    if (!showClock) return;
    FirmwareI18n::setDynamicLabel(clockTime, WallClockText::clock(now).c_str()) /* i18n-data: Numeric wall-clock time; date words use catalog messages. */;
    FirmwareI18n::setLabel(clockWeekday, WallClockText::weekday(now));
    FirmwareI18n::setLabel(clockDate, WallClockText::date(now, true));
}

// A maintenance becomes overdue, and "until 16:00" becomes a date, without a new list.
void ResourceListScreen::refreshMaintenanceLines() {
    for (uint16_t i = 0; i < cachedResourceList.count; ++i) {
        const auto &resource = cachedResourceList.items[i];
        if (!resource.maintenance.count || API::statusOf(resource) != API::ResourceStatus::Maintenance) continue;
        for (uint16_t row = 0; row < rowStatusCount; ++row)
            if (rowStatus[row].id == resource.id)
                FirmwareI18n::setLabel(rowStatus[row].description, MaintenanceText::statusLine(resource.maintenance, !username.empty()));
    }
}

// A picture arrived, changed or went: only the thumbnails that show something else are replaced. The rows stay, and
// with them a press or a scroll in progress.
void ResourceListScreen::refreshThumbs() {
    if (!screen || ResourcePicture::generation() == shownPictures) return;
    shownPictures = ResourcePicture::generation();
    for (uint16_t i = 0; i < rowThumbCount; ++i) {
        RowThumb &thumb = rowThumbs[i];
        const auto &resource = cachedResourceList.items[thumb.index];
        const bool inMaintenance = API::statusOf(resource) == API::ResourceStatus::Maintenance;
        if (ResourcePicture::squarePicture(resource.id, ResourcePicture::Variant::Thumb, inMaintenance) == thumb.shown) continue;
        lv_obj_t *holder = lv_obj_get_parent(thumb.object);
        lv_obj_t *replaced = thumb.object;
        thumb.object = createThumb(holder, resource, thumb.shown);
        lv_obj_delete(replaced);
    }
}

void ResourceListScreen::loop() {
    refreshThumbs();
    sessionHeader.update();
    updateClockHeader();
    sessionsElsewhere.update();
    updateStopLines();
    if (!footer) return;
    setLabelTextIfChanged(footer, username.empty() ? FirmwareI18n::Message::TapNfcCardOrOpenAResource : FirmwareI18n::Message::ResourceOnTheLeftDetailsActionOnTheRight);
}
void ResourceListScreen::onScreenLeave() { overlay.hide(); rowError.clear(); errorResourceId = 0; }
void ResourceListScreen::destroy() {
    rowError.clear();
    actionButtons.clear();
    stopLines.clear();
    if (screen) lv_obj_delete(screen);
    screen = logo = loginContainer = resourceContainer = footer = nullptr;
    clockHeader = clockTime = clockWeekday = clockDate = nullptr;
    rowStatusCount = 0;
    rowThumbCount = 0;
    sessionHeader.detach();
    sessionsElsewhere.detach();
    overlay.detach();
}

void ResourceListScreen::patchRowStatus(RowStatus &row) {
    if (row.core || !row.details) return;
    uint32_t stamp = 0;
    const uint32_t now = millis();
    lv_obj_t *built = nullptr;
    ui::slotCache().forEach(row.id, ui::SlotId::ListRowStatus, [&](const ui::SlotRecord &rec) {
        if (built) return; // one text or badge per row
        stamp = rec.stamp; // unique per applied update, also across owners, keys and reconnects
        if (row.plugin && stamp == row.stamp) { built = row.plugin; return; }
        built = ui::buildRecord(row.details, rec, now, false);
    });
    if (built && built == row.plugin) return; // unchanged: only the row that changed is touched
    if (row.plugin) lv_obj_delete(row.plugin);
    row.plugin = built;
    row.stamp = stamp;
    if (built) lv_obj_align(built, LV_ALIGN_BOTTOM_LEFT, 0, 0);
    lv_obj_set_flag(row.description, LV_OBJ_FLAG_HIDDEN, built != nullptr);
}

void ResourceListScreen::refreshUiSlots() {
    if (!screen || !resourceContainer) return;
    ui::slotCache().expire(millis());
    for (uint16_t i = 0; i < rowStatusCount; ++i) patchRowStatus(rowStatus[i]);
}
